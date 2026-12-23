import { AppError } from "./domain.ts";
import { Store } from "./store.ts";

function cookieValue(request: Request, name: string): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  for (const item of cookie.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(item.slice(separator + 1).trim()); } catch { return undefined; }
  }
  return undefined;
}

async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "请使用 application/json 提交数据");
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 16 * 1024) throw new AppError(413, "PAYLOAD_TOO_LARGE", "请求内容不能超过 16 KB");
  const text = await request.text();
  if (Buffer.byteLength(text) > 16 * 1024) throw new AppError(413, "PAYLOAD_TOO_LARGE", "请求内容不能超过 16 KB");
  try { return JSON.parse(text); } catch { throw new AppError(400, "INVALID_JSON", "请求内容不是有效的 JSON"); }
}

function parseVersion(request: Request, body: unknown): number {
  const rawHeader = request.headers.get("if-match");
  let value: unknown;
  if (rawHeader) value = Number(rawHeader.trim().replace(/^W\//, "").replace(/^"|"$/g, ""));
  else if (body && typeof body === "object" && !Array.isArray(body)) value = (body as Record<string, unknown>).version;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new AppError(428, "VERSION_REQUIRED", "请在 If-Match 标头或 JSON version 字段提供当前版本号");
  }
  return value;
}

function jsonResponse(payload: unknown, status = 200, headers?: HeadersInit): Response {
  const resultHeaders = new Headers(headers);
  resultHeaders.set("Content-Type", "application/json; charset=utf-8");
  resultHeaders.set("Cache-Control", "no-store");
  resultHeaders.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(payload), { status, headers: resultHeaders });
}

function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return jsonResponse({ error: { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) } }, error.status);
  }
  console.error("Unhandled API error:", error);
  return jsonResponse({ error: { code: "INTERNAL_ERROR", message: "服务器暂时无法处理请求" } }, 500);
}

function isEmptyObject(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0);
}

export async function handleApiRequest(request: Request, store: Store): Promise<Response> {
  try {
    const url = new URL(request.url);
    const { pathname } = url;
    const token = cookieValue(request, "assessment_session");
    const method = request.method.toUpperCase();

    if (method === "GET" && pathname === "/api/health") {
      return jsonResponse({ ok: true, service: "health-assessment-demo" });
    }
    if (method === "POST" && pathname === "/api/sessions") {
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "创建 session 不接受额外字段");
      const created = await store.createSession();
      const cookie = [
        `assessment_session=${encodeURIComponent(created.token)}`,
        "HttpOnly",
        "SameSite=Lax",
        "Path=/",
        "Max-Age=86400",
        ...(process.env.NODE_ENV === "production" ? ["Secure"] : []),
      ].join("; ");
      return jsonResponse({ sessionId: created.session.id, status: created.session.status, version: created.session.version }, 201, { "Set-Cookie": cookie });
    }
    if (method === "POST" && pathname === "/api/sessions/current/token/rotate") {
      const rotated = await store.rotateSessionToken(token);
      const cookieParts = [
        "assessment_session=" + encodeURIComponent(rotated.token),
        "HttpOnly",
        "SameSite=Lax",
        "Path=/",
        "Max-Age=86400",
      ];
      if (process.env.NODE_ENV === "production") cookieParts.push("Secure");
      return jsonResponse({ expiresAt: rotated.expiresAt }, 200, { "Set-Cookie": cookieParts.join("; ") });
    }
    if (method === "POST" && pathname === "/api/sessions/current/token/revoke") {
      const revoked = await store.revokeSessionToken(token);
      return jsonResponse(revoked, 200, { "Set-Cookie": "assessment_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
    }
    if (method === "GET" && pathname === "/api/sessions/current") {
      return jsonResponse(await store.getCurrent(token));
    }

    const stepMatch = pathname.match(/^\/api\/sessions\/current\/steps\/([^/]+)$/);
    if (method === "PUT" && stepMatch) {
      const body = await readJson(request);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError(422, "VALIDATION_ERROR", "请求内容需要是 JSON object");
      const version = parseVersion(request, body);
      const step = decodeURIComponent(stepMatch[1]);
      return jsonResponse(await store.saveStep(token, step, (body as Record<string, unknown>).data, version));
    }

    if (method === "POST" && pathname === "/api/sessions/current/complete") {
      const version = parseVersion(request, await readJson(request));
      const result = await store.complete(token, version);
      return jsonResponse({ status: "completed", result: { bmi: result.bmi, bmiCategory: result.bmiCategory, targetBmi: result.targetBmi, targetBmiCategory: result.targetBmiCategory, recommendedCalories: result.recommendedCalories, algorithmVersion: result.algorithmVersion } }, 201);
    }

    if (method === "GET" && pathname === "/api/sessions/current/result") {
      const { member, result } = await store.result(token);
      if (!member) {
        return jsonResponse({
          access: "preview",
          member: false,
          bmi: result.bmi,
          bmiCategory: result.bmiCategory,
          targetBmi: result.targetBmi,
          targetBmiCategory: result.targetBmiCategory,
          recommendedCalories: result.recommendedCalories,
          previewCurve: {
            start: { week: 0, bmi: result.bmi },
            target: { week: result.trajectory.at(-1)?.week ?? 0, bmi: result.targetBmi },
          },
          algorithmVersion: result.algorithmVersion,
          locked: { targetDate: true, trajectory: true },
          message: "完整的目标预测日期与体重曲线可在模拟订阅后查看。",
        });
      }
      return jsonResponse({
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
    }

    if (method === "POST" && pathname === "/api/sessions/current/contact") {
      return jsonResponse(await store.saveContact(token, await readJson(request)));
    }

    // Health consent is an optional privacy placeholder for this interview
    // prototype. The UI does not force it, but the API keeps the same separate
    // resource boundary as the competitor funnel.
    if (method === "GET" && pathname === "/api/sessions/current/health-consents") {
      return jsonResponse(await store.getHealthConsents(token));
    }
    if (method === "POST" && pathname === "/api/sessions/current/health-consents") {
      return jsonResponse(await store.saveHealthConsent(token, await readJson(request)));
    }

    if (method === "POST" && pathname === "/api/sessions/current/offers") {
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "获取方案不接受额外字段");
      return jsonResponse(await store.createOfferExposure(token));
    }

    if (method === "POST" && pathname === "/api/sessions/current/orders") {
      return jsonResponse(await store.createOrder(token, await readJson(request)), 201);
    }

    if (method === "GET" && pathname === "/api/sessions/current/entitlements") {
      return jsonResponse(await store.getEntitlements(token));
    }

    const orderPaymentMatch = pathname.match(/^\/api\/orders\/([^/]+)\/simulate-payment$/);
    if (method === "POST" && orderPaymentMatch) {
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "模拟确认不接受支付结果字段");
      return jsonResponse(await store.simulateOrderPayment(token, decodeURIComponent(orderPaymentMatch[1])));
    }

    const orderMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (method === "GET" && orderMatch) {
      const current = await store.getCurrent(token);
      const orders = (current.orders as Array<Record<string, unknown>> | undefined) ?? [];
      const found = orders.find((order) => order.id === decodeURIComponent(orderMatch[1]));
      if (!found) throw new AppError(404, "ORDER_NOT_FOUND", "找不到该订单");
      return jsonResponse(found);
    }

    if (method === "POST" && pathname === "/api/pay") {
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "模拟支付不接受客户端指定的会员状态");
      return jsonResponse(await store.pay(token));
    }

    return jsonResponse({ error: { code: "NOT_FOUND", message: "找不到这个 API 路径" } }, 404);
  } catch (error) {
    return errorResponse(error);
  }
}
