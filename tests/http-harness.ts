import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { AppError } from "../src/domain.ts";
import { Store } from "../src/store.ts";

function cookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie ?? "";
  const result: Record<string, string> = {};
  for (const segment of header.split(";")) {
    const separator = segment.indexOf("=");
    if (separator < 0) continue;
    const key = segment.slice(0, separator).trim();
    const value = segment.slice(separator + 1).trim();
    try { result[key] = decodeURIComponent(value); } catch { /* ignore malformed cookie */ }
  }
  return result;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "請使用 application/json 提交資料");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 16 * 1024) throw new AppError(413, "PAYLOAD_TOO_LARGE", "請求內容不能超過 16 KB");
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(400, "INVALID_JSON", "請求內容不是有效的 JSON");
  }
}

function parseVersion(req: IncomingMessage, body: unknown): number {
  const rawHeader = req.headers["if-match"];
  let value: unknown;
  if (typeof rawHeader === "string") {
    const normalized = rawHeader.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
    value = Number(normalized);
  } else if (body && typeof body === "object" && !Array.isArray(body)) {
    value = (body as Record<string, unknown>).version;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new AppError(428, "VERSION_REQUIRED", "請在 If-Match 標頭或 JSON version 欄位提供目前版本號");
  }
  return value;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const data = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(data);
}

function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof AppError) {
    sendJson(res, error.status, { error: { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) } });
    return;
  }
  console.error("Unhandled request error:", error);
  sendJson(res, 500, { error: { code: "INTERNAL_ERROR", message: "服务器暂时无法处理请求" } });
}

async function handle(req: IncomingMessage, res: ServerResponse, store: Store, production: boolean): Promise<void> {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const { pathname } = url;
    if (req.method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { ok: true, service: "health-assessment-demo" });
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions") {
      const body = await readJson(req);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 0) {
        throw new AppError(422, "VALIDATION_ERROR", "建立 session 不接受額外欄位");
      }
      const created = await store.createSession();
      const cookie = [
        `assessment_session=${encodeURIComponent(created.token)}`,
        "HttpOnly",
        "SameSite=Lax",
        "Path=/",
        "Max-Age=86400",
        ...(production ? ["Secure"] : []),
      ].join("; ");
      res.setHeader("Set-Cookie", cookie);
      sendJson(res, 201, { sessionId: created.session.id, status: created.session.status, version: created.session.version });
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/token/rotate") {
      const rotated = await store.rotateSessionToken(cookies(req).assessment_session);
      res.setHeader("Set-Cookie", "assessment_session=" + encodeURIComponent(rotated.token) + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400");
      sendJson(res, 200, { expiresAt: rotated.expiresAt });
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/token/revoke") {
      const revoked = await store.revokeSessionToken(cookies(req).assessment_session);
      res.setHeader("Set-Cookie", "assessment_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
      sendJson(res, 200, revoked);
      return;
    }

    const token = cookies(req).assessment_session;
    if (req.method === "GET" && pathname === "/api/sessions/current") {
      sendJson(res, 200, await store.getCurrent(token));
      return;
    }
    const stepMatch = pathname.match(/^\/api\/sessions\/current\/steps\/([^/]+)$/);
    if (req.method === "PUT" && stepMatch) {
      const body = await readJson(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new AppError(422, "VALIDATION_ERROR", "請求內容需要是 JSON object");
      }
      const version = parseVersion(req, body);
      const data = (body as Record<string, unknown>).data;
      const step = decodeURIComponent(stepMatch[1]);
      sendJson(res, 200, await store.saveStep(token, step, data, version));
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/complete") {
      const body = await readJson(req);
      const version = parseVersion(req, body);
      const result = await store.complete(token, version);
      sendJson(res, 201, { status: "completed", result: { bmi: result.bmi, bmiCategory: result.bmiCategory, targetBmi: result.targetBmi, targetBmiCategory: result.targetBmiCategory, recommendedCalories: result.recommendedCalories, algorithmVersion: result.algorithmVersion } });
      return;
    }
    if (req.method === "GET" && pathname === "/api/sessions/current/result") {
      const { member, result } = await store.result(token);
      if (!member) {
        sendJson(res, 200, {
          access: "preview",
          member: false,
          bmi: result.bmi,
          bmiCategory: result.bmiCategory,
          targetBmi: result.targetBmi,
          targetBmiCategory: result.targetBmiCategory,
          recommendedCalories: result.recommendedCalories,
          previewCurve: { start: { week: 0, bmi: result.bmi }, target: { week: result.trajectory.at(-1)?.week ?? 0, bmi: result.targetBmi } },
          algorithmVersion: result.algorithmVersion,
          locked: { targetDate: true, trajectory: true },
          message: "完整的目標預測日期與體重曲線可在模擬訂閱後查看。",
        });
        return;
      }
      sendJson(res, 200, {
        access: "full",
        member: true,
        bmi: result.bmi,
        bmiCategory: result.bmiCategory,
        targetBmi: result.targetBmi,
        targetBmiCategory: result.targetBmiCategory,
        recommendedCalories: result.recommendedCalories,
        targetDate: result.targetDate,
        trajectory: result.trajectory,
        algorithmVersion: result.algorithmVersion,
        inputs: result.inputs,
        createdAt: result.createdAt,
      });
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/contact") {
      sendJson(res, 200, await store.saveContact(token, await readJson(req)));
      return;
    }
    if (req.method === "GET" && pathname === "/api/sessions/current/health-consents") {
      sendJson(res, 200, await store.getHealthConsents(token));
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/health-consents") {
      sendJson(res, 200, await store.saveHealthConsent(token, await readJson(req)));
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/offers") {
      const body = await readJson(req);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 0) throw new AppError(422, "VALIDATION_ERROR", "获取方案不接受额外字段");
      sendJson(res, 200, await store.createOfferExposure(token));
      return;
    }
    if (req.method === "POST" && pathname === "/api/sessions/current/orders") {
      sendJson(res, 201, await store.createOrder(token, await readJson(req)));
      return;
    }
    if (req.method === "GET" && pathname === "/api/sessions/current/entitlements") {
      sendJson(res, 200, await store.getEntitlements(token));
      return;
    }
    const paymentMatch = pathname.match(/^\/api\/orders\/([^/]+)\/simulate-payment$/);
    if (req.method === "POST" && paymentMatch) {
      const body = await readJson(req);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 0) throw new AppError(422, "VALIDATION_ERROR", "模拟确认不接受支付结果字段");
      sendJson(res, 200, await store.simulateOrderPayment(token, decodeURIComponent(paymentMatch[1])));
      return;
    }
    if (req.method === "POST" && pathname === "/api/pay") {
      const body = await readJson(req);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 0) {
        throw new AppError(422, "VALIDATION_ERROR", "模擬支付不接受客戶端指定的會員狀態");
      }
      sendJson(res, 200, await store.pay(token));
      return;
    }
    sendJson(res, 404, { error: { code: "NOT_FOUND", message: "找不到這個 API 路徑" } });
  } catch (error) {
    sendError(res, error);
  }
}

export function createApiTestHarness(options: { databaseUrl?: string; production?: boolean } = {}): { server: Server; close: () => Promise<void> } {
  const store = new Store(options.databaseUrl ?? process.env.DATABASE_URL);
  const server = createServer((req, res) => { void handle(req, res, store, options.production ?? process.env.NODE_ENV === "production"); });
  return { server, close: () => store.close() };
}
