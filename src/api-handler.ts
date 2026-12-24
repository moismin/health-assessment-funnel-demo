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

function jsonResponse(payload: unknown, status = 200, options: { headers?: HeadersInit; cookies?: string[] } = {}): Response {
  const resultHeaders = new Headers(options.headers);
  resultHeaders.set("Content-Type", "application/json; charset=utf-8");
  resultHeaders.set("Cache-Control", "no-store");
  resultHeaders.set("X-Content-Type-Options", "nosniff");
  for (const cookie of options.cookies ?? []) resultHeaders.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(payload), { status, headers: resultHeaders });
}

const SESSION_COOKIE_MAX_AGE = 24 * 60 * 60;
const USER_COOKIE_MAX_AGE = 180 * 24 * 60 * 60;

function buildCookie(name: string, value: string, maxAge: number): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAge}`,
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : []),
  ].join("; ");
}

function clearCookie(name: string): string {
  return `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "local";
}

function rateLimitFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

async function enforceRateLimit(store: Store, key: string, limit: number, windowMs = 60_000): Promise<void> {
  const result = await store.consumeRateLimit(key, limit, windowMs);
  if (!result.allowed) {
    throw new AppError(429, "RATE_LIMITED", "请求过于频繁，请稍后再试", { retryAfterSeconds: result.retryAfterSeconds });
  }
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

type StoredResult = Awaited<ReturnType<Store["result"]>>["result"];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The free projection deliberately returns only the two BMI endpoints. Do not
 * add weeks/dates here: the number of weeks combined with today's date would
 * let a non-member reconstruct the protected target date.
 */
function previewResultPayload(result: StoredResult): Record<string, unknown> {
  return {
    access: "preview",
    member: false,
    bmi: result.bmi,
    bmiCategory: result.bmiCategory,
    targetBmi: result.targetBmi,
    targetBmiCategory: result.targetBmiCategory,
    recommendedCalories: result.recommendedCalories,
    previewCurve: {
      start: { bmi: result.bmi },
      target: { bmi: result.targetBmi },
    },
    algorithmVersion: result.algorithmVersion,
    locked: { targetDate: true, trajectory: true },
    message: "完整的目标预测日期与体重曲线会在支付后显示。",
  };
}

function fullResultPayload(result: StoredResult): Record<string, unknown> {
  return {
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
  };
}

export async function handleApiRequest(request: Request, store: Store): Promise<Response> {
  try {
    const url = new URL(request.url);
    const { pathname } = url;
    const token = cookieValue(request, "assessment_session");
    const userToken = cookieValue(request, "assessment_user");
    const method = request.method.toUpperCase();

    if (method === "GET" && pathname === "/api/health") {
      try {
        await store.ping();
        return jsonResponse({ ok: true, service: "health-assessment-demo", database: "ok" });
      } catch (error) {
        console.error("Health check failed:", error);
        return jsonResponse({ ok: false, service: "health-assessment-demo", database: "unavailable" }, 503);
      }
    }
    if (method === "POST" && pathname === "/api/sessions") {
      await enforceRateLimit(store, `sessions:${clientIp(request)}`, rateLimitFromEnv("RATE_LIMIT_SESSIONS_PER_MINUTE", 60));
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "创建 session 不接受额外字段");
      const created = await store.createSession(userToken);
      const cookies = [
        buildCookie("assessment_session", created.token, SESSION_COOKIE_MAX_AGE),
        buildCookie("assessment_user", created.userToken, USER_COOKIE_MAX_AGE),
      ];
      return jsonResponse({ sessionId: created.session.id, status: created.session.status, version: created.session.version }, 201, { cookies });
    }
    if (method === "POST" && pathname === "/api/sessions/current/token/rotate") {
      const rotated = await store.rotateSessionToken(token);
      return jsonResponse({ expiresAt: rotated.expiresAt }, 200, { cookies: [buildCookie("assessment_session", rotated.token, SESSION_COOKIE_MAX_AGE)] });
    }
    if (method === "POST" && pathname === "/api/sessions/current/token/revoke") {
      const revoked = await store.revokeSessionToken(token);
      return jsonResponse(revoked, 200, { cookies: [clearCookie("assessment_session")] });
    }
    if (method === "GET" && pathname === "/api/sessions/current") {
      return jsonResponse(await store.getCurrent(token));
    }

    // Read-only demo comparison endpoint. It never mutates data and only
    // resolves sessions explicitly marked with `isDemo` by the seed script.
    const demoResultMatch = pathname.match(/^\/api\/demo\/sessions\/([^/]+)\/result$/);
    if (method === "GET" && demoResultMatch) {
      const sessionId = decodeURIComponent(demoResultMatch[1]);
      if (!UUID_PATTERN.test(sessionId)) {
        throw new AppError(404, "DEMO_SESSION_NOT_FOUND", "找不到该演示 session");
      }
      const view = url.searchParams.get("view");
      if (view !== null && view !== "preview" && view !== "full") {
        throw new AppError(422, "VALIDATION_ERROR", "view 只能是 preview 或 full", { field: "view", allowed: ["preview", "full"] });
      }
      const { member, result } = await store.resultBySessionId(sessionId);
      if (view === "preview" || (view === null && !member)) return jsonResponse(previewResultPayload(result));
      if (!member) throw new AppError(402, "SUBSCRIPTION_REQUIRED", "该演示测评尚未支付，完整结果不可见");
      return jsonResponse(fullResultPayload(result));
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
      return jsonResponse(member ? fullResultPayload(result) : previewResultPayload(result));
    }

    if (method === "POST" && pathname === "/api/sessions/current/contact") {
      return jsonResponse(await store.saveContact(token, await readJson(request)));
    }

    // Health-data consent is recorded as its own resource and is checked by
    // complete(): a granted record is required before results can be created.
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
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "支付确认不接受支付结果字段");
      return jsonResponse(await store.simulateOrderPayment(token, decodeURIComponent(orderPaymentMatch[1])));
    }

    const orderMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (method === "GET" && orderMatch) {
      return jsonResponse(await store.getOrder(token, decodeURIComponent(orderMatch[1])));
    }

    if (method === "POST" && pathname === "/api/pay") {
      if (!isEmptyObject(await readJson(request))) throw new AppError(422, "VALIDATION_ERROR", "支付不接受客户端指定的会员状态");
      await enforceRateLimit(store, `pay:${clientIp(request)}`, rateLimitFromEnv("RATE_LIMIT_PAY_PER_MINUTE", 30));
      return jsonResponse(await store.pay(token));
    }

    return jsonResponse({ error: { code: "NOT_FOUND", message: "找不到这个 API 路径" } }, 404);
  } catch (error) {
    return errorResponse(error);
  }
}
