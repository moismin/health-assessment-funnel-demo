import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createApiTestHarness } from "./http-harness.ts";
import { getFreeTcpPort } from "../src/database.ts";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaClient } from "@prisma/client";

let app: ReturnType<typeof createApiTestHarness>;
let localDatabase: PGlite | undefined;
let pgServer: PGLiteSocketServer | undefined;
let testPrisma: PrismaClient | undefined;
let baseUrl = "";
let cookie = "";
let userCookie = "";
let pgPort = 0;

before(async () => {
  // Never reuse the application / migration URL, even when a local .env exists.
  let databaseUrl = process.env.TEST_DATABASE_URL;
  if (databaseUrl) {
    const url = new URL(databaseUrl);
    if (!["localhost", "127.0.0.1"].includes(url.hostname) ||
        url.pathname !== "/health_assessment_test" ||
        [...url.searchParams.keys()].some((key) => key !== "schema") ||
        (url.searchParams.get("schema") ?? "public") !== "public") {
      throw new Error("TEST_DATABASE_URL 必须指向本机专用的 health_assessment_test 测试库。");
    }
    testPrisma = new PrismaClient({ datasourceUrl: databaseUrl });
    await testPrisma.$connect();
  } else {
    localDatabase = new PGlite();
    await localDatabase.waitReady;
    const migrationsDirectory = new URL("../prisma/migrations/", import.meta.url);
    const migrationNames = readdirSync(migrationsDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const name of migrationNames) {
      await localDatabase.exec(readFileSync(new URL(`${name}/migration.sql`, migrationsDirectory), "utf8"));
    }
    pgPort = await getFreeTcpPort();
    pgServer = new PGLiteSocketServer({ db: localDatabase, port: pgPort, host: "127.0.0.1", maxConnections: 10 });
    await pgServer.start();
    databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/postgres?schema=public`;
  }
  app = createApiTestHarness({ databaseUrl });
  await new Promise<void>((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen(0, "127.0.0.1", resolve);
  });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(() => {
  // Each test starts as a fresh anonymous browser (no session/user cookies).
  cookie = "";
  userCookie = "";
});

after(async () => {
  if (app?.server.listening) await new Promise<void>((resolve) => app.server.close(() => resolve()));
  if (app) await app.close();
  if (testPrisma) await testPrisma.$disconnect();
  if (pgServer) await pgServer.stop();
  if (localDatabase) await localDatabase.close();
});

async function executeSql(sql: string): Promise<void> {
  if (testPrisma) {
    await testPrisma.$executeRawUnsafe(sql);
    return;
  }
  if (!localDatabase) throw new Error("No integration test database is ready");
  await localDatabase.exec(sql);
}

async function queryRows<T extends object>(sql: string): Promise<T[]> {
  if (testPrisma) return testPrisma.$queryRawUnsafe<T[]>(sql);
  if (!localDatabase) throw new Error("No integration test database is ready");
  const result = await localDatabase.query<T>(sql);
  return result.rows;
}

async function request(path: string, options: RequestInit = {}): Promise<{ response: Response; data: any }> {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Cookie")) {
    const jar = [userCookie, cookie].filter(Boolean).join("; ");
    if (jar) headers.set("Cookie", jar);
  }
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
  for (const raw of response.headers.getSetCookie()) {
    const [pair, ...attributes] = raw.split(";");
    const separator = pair.indexOf("=");
    if (separator < 0) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    const expired = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
    if (name === "assessment_session") cookie = value && !expired ? `assessment_session=${value}` : "";
    if (name === "assessment_user") userCookie = value && !expired ? `assessment_user=${value}` : "";
  }
  const data = await response.json().catch(() => null);
  return { response, data };
}

/** Same as request() but never attaches a session cookie (public demo endpoint). */
async function anonymousRequest(path: string): Promise<{ response: Response; data: any }> {
  const response = await fetch(`${baseUrl}${path}`);
  const data = await response.json().catch(() => null);
  return { response, data };
}

async function createSession(): Promise<any> {
  const result = await request("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(result.response.status, 201);
  assert.ok(cookie.startsWith("assessment_session="));
  assert.ok(userCookie.startsWith("assessment_user="));
  return result.data;
}

async function save(step: string, data: unknown, version: number): Promise<{ response: Response; data: any }> {
  return request(`/api/sessions/current/steps/${step}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data, version }),
  });
}

const baselineProfile = { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" };
const baselineBody = { age: 28, heightCm: 168, weightKg: 70, targetWeightKg: 64 };

async function completeCurrentSession(profile: Record<string, unknown> = baselineProfile, body: Record<string, unknown> = baselineBody): Promise<void> {
  let version = 0;
  const steps = [
    ["profile", profile],
    ["body", body],
    ["activity", { frequency: "moderate" }],
  ] as const;
  for (const [step, data] of steps) {
    const result = await save(step, data, version);
    assert.equal(result.response.status, 200);
    version = result.data.version;
  }
  const consent = await request("/api/sessions/current/health-consents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ consentType: "health_data", policyVersion: "demo-privacy-v1", consentPlace: "test" }),
  });
  assert.equal(consent.response.status, 200);
  const completed = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
  assert.equal(completed.response.status, 201);
}

async function finishAssessment(): Promise<void> {
  await createSession();
  await completeCurrentSession();
}

test("creates a session and restores step answers after a subsequent read", async () => {
  const noSession = await request("/api/sessions/current");
  assert.equal(noSession.response.status, 401);
  await createSession();
  const profileAnswer = { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" };
  const profile = await save("profile", profileAnswer, 0);
  assert.equal(profile.response.status, 200);
  assert.equal(profile.data.version, 1);
  const current = await request("/api/sessions/current");
  assert.equal(current.response.status, 200);
  assert.deepEqual(current.data.answers.profile, profileAnswer);
  assert.deepEqual(current.data.completedSteps, ["profile"]);
});

test("rotates and revokes session tokens", async () => {
  await createSession();
  const originalCookie = cookie;
  const rotated = await request("/api/sessions/current/token/rotate", { method: "POST" });
  assert.equal(rotated.response.status, 200);
  assert.equal(typeof rotated.data.expiresAt, "string");
  const rotatedCookie = cookie;
  assert.notEqual(rotatedCookie, originalCookie);
  const oldTokenRead = await request("/api/sessions/current", { headers: { Cookie: originalCookie } });
  assert.equal(oldTokenRead.response.status, 401);
  const current = await request("/api/sessions/current");
  assert.equal(current.response.status, 200);
  const revoked = await request("/api/sessions/current/token/revoke", { method: "POST" });
  assert.equal(revoked.response.status, 200);
  const afterRevoke = await request("/api/sessions/current", { headers: { Cookie: rotatedCookie } });
  assert.equal(afterRevoke.response.status, 401);
});

test("rejects a token that is past its one-day expiry", async () => {
  await createSession();
  await executeSql("UPDATE session_tokens SET expires_at = now() - interval '1 minute'");
  const expired = await request("/api/sessions/current");
  assert.equal(expired.response.status, 401);
  assert.equal(expired.data.error.code, "SESSION_TOKEN_EXPIRED");
});

test("allows out-of-order upserts and rejects stale concurrent versions", async () => {
  await createSession();
  const first = await save("body", { age: 30, heightCm: 170, weightKg: 70, targetWeightKg: 63 }, 0);
  assert.equal(first.response.status, 200);
  const concurrent = await Promise.all([
    save("activity", { frequency: "light" }, 1),
    save("activity", { frequency: "high" }, 1),
  ]);
  assert.deepEqual(concurrent.map((item) => item.response.status).sort(), [200, 409]);
  const current = await request("/api/sessions/current");
  assert.equal(current.data.answers.body.weightKg, 70);
  assert.equal(current.data.completedSteps.filter((step: string) => step === "activity").length, 1);
});

test("updates the same step without creating duplicates, while a stale retry conflicts", async () => {
  await createSession();
  const original = await save("profile", { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" }, 0);
  assert.equal(original.response.status, 200);
  const staleRetry = await save("profile", { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" }, 0);
  assert.equal(staleRetry.response.status, 409);
  const currentVersionUpdate = await save("profile", { gender: "female", ageBand: "30_39", goal: "maintain", currentBuild: "plus_sized", targetBuild: "plus_sized" }, 1);
  assert.equal(currentVersionUpdate.response.status, 200);
  const current = await request("/api/sessions/current");
  assert.equal(current.data.version, 2);
  assert.deepEqual(current.data.completedSteps, ["profile"]);
  assert.equal(current.data.answers.profile.goal, "maintain");
});

test("isolates answers between session cookies", async () => {
  await createSession();
  const firstCookie = cookie;
  await save("profile", { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" }, 0);
  await createSession();
  const secondCookie = cookie;
  assert.notEqual(firstCookie, secondCookie);
  const secondSession = await request("/api/sessions/current");
  assert.deepEqual(secondSession.data.answers, {});
  const firstSession = await request("/api/sessions/current", { headers: { Cookie: firstCookie } });
  assert.equal(firstSession.data.answers.profile.ageBand, "18_29");
  assert.equal(firstSession.data.answers.profile.goal, "lose_weight");
});

test("rejects invalid data without saving it", async () => {
  await createSession();
  const invalid = await save("body", { age: 17, heightCm: 170, weightKg: 70, targetWeightKg: 63 }, 0);
  assert.equal(invalid.response.status, 422);
  const current = await request("/api/sessions/current");
  assert.equal(current.data.version, 0);
  assert.deepEqual(current.data.answers, {});
});

test("rejects malformed, oversized and non-JSON requests with explicit status codes", async () => {
  await createSession();
  const missingType = await request("/api/sessions/current/steps/profile", {
    method: "PUT",
    body: JSON.stringify({ version: 0, data: { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" } }),
  });
  assert.equal(missingType.response.status, 415);

  const malformed = await request("/api/sessions/current/steps/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(malformed.response.status, 400);

  const oversized = await request("/api/sessions/current/steps/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: 0, data: { payload: "x".repeat(20_000) } }),
  });
  assert.equal(oversized.response.status, 413);
});

test("requires a version precondition before changing a step", async () => {
  await createSession();
  const result = await request("/api/sessions/current/steps/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" } }),
  });
  assert.equal(result.response.status, 428);
});

test("requires every step before calculation", async () => {
  await createSession();
  const result = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: 0 }),
  });
  assert.equal(result.response.status, 422);
  assert.equal(result.data.error.code, "VALIDATION_ERROR");
});

test("keeps protected fields out of the free response and reveals them after idempotent payment", async () => {
  await createSession();
  const premature = await request("/api/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(premature.response.status, 409);
  const tamper = await request("/api/pay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription_status: "active" }),
  });
  assert.equal(tamper.response.status, 422);
  await finishAssessment();

  const preview = await request("/api/sessions/current/result");
  assert.equal(preview.response.status, 200);
  assert.equal(preview.data.member, false);
  assert.equal(preview.data.locked.trajectory, true);
  assert.equal("trajectory" in preview.data, false);
  assert.equal("targetDate" in preview.data, false);
  assert.equal("inputs" in preview.data, false);
  // The preview must not leak the number of weeks (target date is derivable
  // from today + weeks), nor any per-week trajectory fields.
  assert.deepEqual(preview.data.previewCurve, { start: { bmi: preview.data.bmi }, target: { bmi: preview.data.targetBmi } });
  assert.equal(/"week"|"date"/.test(JSON.stringify(preview.data)), false);

  const firstPay = await request("/api/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const repeatedPay = await request("/api/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(firstPay.response.status, 200);
  assert.equal(firstPay.data.activatedAt, repeatedPay.data.activatedAt);

  const full = await request("/api/sessions/current/result");
  assert.equal(full.data.member, true);
  assert.ok(Array.isArray(full.data.trajectory));
  assert.equal(typeof full.data.targetDate, "string");
  assert.ok(full.data.inputs.body);
});

test("keeps contact, offer, order, mock payment and entitlement states separate", async () => {
  await createSession();
  await finishAssessment();

  const consent = await request("/api/sessions/current/health-consents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ consentType: "health_data", policyVersion: "demo-privacy-v1", consentPlace: "result-preview" }),
  });
  assert.equal(consent.response.status, 200);
  assert.equal(consent.data.status, "granted");
  const consents = await request("/api/sessions/current/health-consents");
  assert.equal(consents.response.status, 200);
  assert.equal(consents.data.consents.length, 1);

  const contact = await request("/api/sessions/current/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "demo@example.com", emailConsent: true }),
  });
  assert.equal(contact.response.status, 200);
  assert.equal(contact.data.emailConsent, true);

  const offers = await request("/api/sessions/current/offers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(offers.response.status, 200);
  assert.equal(offers.data.offers.length, 3);
  assert.ok(offers.data.offers.every((offer: any) => offer.isMockPrice === true && offer.currency === "CNY"));

  const createdOrder = await request("/api/sessions/current/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offerExposureId: offers.data.offers[0].offerExposureId, provider: "alipay" }),
  });
  assert.equal(createdOrder.response.status, 201);
  assert.equal(createdOrder.data.status, "payment_pending");
  assert.equal(createdOrder.data.simulated, true);

  // Production-only route: confirm the real handler serves an order detail.
  const fetchedOrder = await request(`/api/orders/${createdOrder.data.orderId}`);
  assert.equal(fetchedOrder.response.status, 200);
  assert.equal(fetchedOrder.data.id, createdOrder.data.orderId);

  const paid = await request(`/api/orders/${createdOrder.data.orderId}/simulate-payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(paid.response.status, 200);
  assert.equal(paid.data.status, "active");
  assert.equal(paid.data.provider, "alipay");
  assert.equal(paid.data.notificationStatus, "pending");

  const entitlements = await request("/api/sessions/current/entitlements");
  assert.equal(entitlements.response.status, 200);
  assert.equal(entitlements.data.entitlements.length, 1);
  assert.equal(entitlements.data.entitlements[0].key, "starter-wellness-plan");

  // The UI checkout path (orders + simulate-payment) must also unlock the full
  // result, not only the legacy /api/pay endpoint.
  const afterOrderPayment = await request("/api/sessions/current/result");
  assert.equal(afterOrderPayment.response.status, 200);
  assert.equal(afterOrderPayment.data.member, true);
  assert.equal(afterOrderPayment.data.access, "full");
  assert.ok(Array.isArray(afterOrderPayment.data.trajectory));

  const repeated = await request(`/api/orders/${createdOrder.data.orderId}/simulate-payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(repeated.response.status, 200);
  assert.equal(repeated.data.alreadyPaid, true);
});

test("keeps membership and entitlements when a new session is created for the same anonymous user", async () => {
  await createSession();
  await completeCurrentSession();
  const firstSession = await request("/api/sessions/current");
  const firstSessionId = firstSession.data.sessionId;
  const firstSessionCookie = cookie;

  const offers = await request("/api/sessions/current/offers", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(offers.response.status, 200);
  const order = await request("/api/sessions/current/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offerExposureId: offers.data.offers[0].offerExposureId, provider: "alipay" }),
  });
  assert.equal(order.response.status, 201);
  const paid = await request(`/api/orders/${order.data.orderId}/simulate-payment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(paid.response.status, 200);

  // Simulate the short-lived session token being gone while the browser still
  // holds the longer-lived anonymous user cookie.
  cookie = "";
  const second = await createSession();
  assert.notEqual(second.sessionId, firstSessionId);
  await completeCurrentSession();

  const result = await request("/api/sessions/current/result");
  assert.equal(result.response.status, 200);
  assert.equal(result.data.member, true);
  assert.ok(Array.isArray(result.data.trajectory));

  const entitlements = await request("/api/sessions/current/entitlements");
  assert.equal(entitlements.response.status, 200);
  assert.equal(entitlements.data.entitlements.length, 1);

  const oldSession = await request("/api/sessions/current", { headers: { Cookie: firstSessionCookie } });
  assert.equal(oldSession.response.status, 200);
  assert.equal(oldSession.data.sessionId, firstSessionId);
  assert.equal(oldSession.data.subscription.status, "active");
});

test("requires a granted health-data consent before completion", async () => {
  await createSession();
  let version = 0;
  for (const [step, data] of [["profile", baselineProfile], ["body", baselineBody], ["activity", { frequency: "moderate" }]] as const) {
    const saved = await save(step, data, version);
    assert.equal(saved.response.status, 200);
    version = saved.data.version;
  }

  const blocked = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
  assert.equal(blocked.response.status, 422);
  assert.equal(blocked.data.error.code, "HEALTH_CONSENT_REQUIRED");

  const consent = await request("/api/sessions/current/health-consents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ consentType: "health_data", policyVersion: "demo-privacy-v1", consentPlace: "test" }),
  });
  assert.equal(consent.response.status, 200);
  const completed = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
  assert.equal(completed.response.status, 201);
});

test("rate-limits session creation per client IP", async () => {
  const previous = process.env.RATE_LIMIT_SESSIONS_PER_MINUTE;
  process.env.RATE_LIMIT_SESSIONS_PER_MINUTE = "2";
  try {
    const ip = "203.0.113.77";
    const headers = { "Content-Type": "application/json", "X-Forwarded-For": ip };
    const first = await request("/api/sessions", { method: "POST", headers, body: "{}" });
    const second = await request("/api/sessions", { method: "POST", headers, body: "{}" });
    assert.equal(first.response.status, 201);
    assert.equal(second.response.status, 201);
    const blocked = await request("/api/sessions", { method: "POST", headers, body: "{}" });
    assert.equal(blocked.response.status, 429);
    assert.equal(blocked.data.error.code, "RATE_LIMITED");
    assert.ok(blocked.data.error.details.retryAfterSeconds >= 1);

    const otherIp = await request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.78" },
      body: "{}",
    });
    assert.equal(otherIp.response.status, 201);
  } finally {
    if (previous === undefined) delete process.env.RATE_LIMIT_SESSIONS_PER_MINUTE;
    else process.env.RATE_LIMIT_SESSIONS_PER_MINUTE = previous;
  }
});

test("finds an order by id even when it is older than the five most recent orders", async () => {
  await createSession();
  await completeCurrentSession();
  const orders = [];
  for (let call = 0; call < 2; call += 1) {
    const offers = await request("/api/sessions/current/offers", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(offers.response.status, 200);
    for (const offer of offers.data.offers) {
      const order = await request("/api/sessions/current/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerExposureId: offer.offerExposureId, provider: "alipay" }),
      });
      assert.equal(order.response.status, 201);
      orders.push(order.data.orderId);
    }
  }
  assert.equal(orders.length, 6);

  const current = await request("/api/sessions/current");
  assert.equal(current.data.orders.length, 5);
  const notInSummary = orders.find((id) => !current.data.orders.some((order: any) => order.id === id));
  assert.ok(notInSummary, "one of the six orders must fall outside the five-order summary");

  const found = await request(`/api/orders/${notInSummary}`);
  assert.equal(found.response.status, 200);
  assert.equal(found.data.id, notInSummary);
});

test("rejects malformed, out-of-range and injected step payloads at the HTTP boundary", async () => {
  await createSession();
  const invalidBodies: Array<[string, unknown]> = [
    ["string numbers", { age: "28", heightCm: 168, weightKg: 70, targetWeightKg: 64 }],
    ["null height", { age: 28, heightCm: null, weightKg: 70, targetWeightKg: 64 }],
    ["empty body step", {}],
    ["non-integer age", { age: 28.5, heightCm: 168, weightKg: 70, targetWeightKg: 64 }],
    ["height below minimum", { age: 28, heightCm: 119.9, weightKg: 70, targetWeightKg: 64 }],
    ["height above maximum", { age: 28, heightCm: 230.1, weightKg: 70, targetWeightKg: 64 }],
    ["weight below minimum", { age: 28, heightCm: 168, weightKg: 29.9, targetWeightKg: 30 }],
    ["weight above maximum", { age: 28, heightCm: 168, weightKg: 300.1, targetWeightKg: 200 }],
    ["target below minimum", { age: 28, heightCm: 168, weightKg: 70, targetWeightKg: 29.9 }],
    ["target above maximum", { age: 28, heightCm: 168, weightKg: 70, targetWeightKg: 300.1 }],
    ["two decimal places", { age: 28, heightCm: 168.05, weightKg: 70, targetWeightKg: 64 }],
    ["member field injection", { age: 28, heightCm: 168, weightKg: 70, targetWeightKg: 64, subscription_status: "active" }],
  ];
  for (const [label, data] of invalidBodies) {
    const result = await save("body", data, 0);
    assert.equal(result.response.status, 422, label);
  }
  const injectedProfile = await save("profile", { ...baselineProfile, role: "admin" }, 0);
  assert.equal(injectedProfile.response.status, 422);
  const badEnum = await save("activity", { frequency: "extreme" }, 0);
  assert.equal(badEnum.response.status, 422);
  const unknownStep = await save("payment", { paid: true }, 0);
  assert.equal(unknownStep.response.status, 404);
  // 1e999 is valid JSON and parses to Infinity, which must also be rejected.
  const nonFinite = await request("/api/sessions/current/steps/body", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: '{"version":0,"data":{"age":28,"heightCm":1e999,"weightKg":70,"targetWeightKg":64}}',
  });
  assert.equal(nonFinite.response.status, 422);
  const current = await request("/api/sessions/current");
  assert.equal(current.data.version, 0);
  assert.deepEqual(current.data.answers, {});
});

test("blocks completion until every field is present, then accepts the boundary values", async () => {
  await createSession();
  let version = 0;
  let saved = await save("profile", { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized" }, version);
  assert.equal(saved.response.status, 200);
  version = saved.data.version;
  saved = await save("body", { age: 28, heightCm: 168, weightKg: 70 }, version);
  assert.equal(saved.response.status, 200);
  version = saved.data.version;
  saved = await save("activity", { frequency: "moderate" }, version);
  assert.equal(saved.response.status, 200);
  version = saved.data.version;

  const incomplete = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
  assert.equal(incomplete.response.status, 422);
  assert.equal(incomplete.data.error.code, "VALIDATION_ERROR");

  saved = await save("profile", { targetBuild: "mid_sized" }, version);
  assert.equal(saved.response.status, 200);
  version = saved.data.version;
  saved = await save("body", { targetWeightKg: 64 }, version);
  assert.equal(saved.response.status, 200);
  version = saved.data.version;
  const consent = await request("/api/sessions/current/health-consents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ consentType: "health_data", policyVersion: "demo-privacy-v1", consentPlace: "test" }),
  });
  assert.equal(consent.response.status, 200);
  const completed = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
  assert.equal(completed.response.status, 201);
});

test("enforces target-weight 70%/130% and maintenance 3% boundaries at completion", async () => {
  const gainProfile = { ...baselineProfile, goal: "gain_weight" };
  const maintainProfile = { ...baselineProfile, goal: "maintain" };
  const heavyBody = { ...baselineBody, weightKg: 100, heightCm: 175 };
  const cases: Array<[string, Record<string, unknown>, Record<string, unknown>, number]> = [
    ["lose at 70% boundary", baselineProfile, { ...heavyBody, targetWeightKg: 70 }, 201],
    ["lose below 70%", baselineProfile, { ...heavyBody, targetWeightKg: 69.9 }, 422],
    ["lose target not below current", baselineProfile, { ...heavyBody, targetWeightKg: 100 }, 422],
    ["gain at 130% boundary", gainProfile, { ...heavyBody, targetWeightKg: 130 }, 201],
    ["gain above 130%", gainProfile, { ...heavyBody, targetWeightKg: 130.1 }, 422],
    ["gain target not above current", gainProfile, { ...heavyBody, targetWeightKg: 100 }, 422],
    ["maintain at +3% boundary", maintainProfile, { ...heavyBody, targetWeightKg: 103 }, 201],
    ["maintain above +3%", maintainProfile, { ...heavyBody, targetWeightKg: 103.1 }, 422],
    ["maintain below -3%", maintainProfile, { ...heavyBody, targetWeightKg: 96.9 }, 422],
  ];
  for (const [label, profile, body, expected] of cases) {
    await createSession();
    let version = 0;
    for (const [step, data] of [["profile", profile], ["body", body], ["activity", { frequency: "moderate" }]] as const) {
      const saved = await save(step, data, version);
      assert.equal(saved.response.status, 200, `${label}: ${step}`);
      version = saved.data.version;
    }
    const consent = await request("/api/sessions/current/health-consents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consentType: "health_data", policyVersion: "demo-privacy-v1", consentPlace: "test" }),
    });
    assert.equal(consent.response.status, 200, `${label}: consent`);
    const completed = await request("/api/sessions/current/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    });
    assert.equal(completed.response.status, expected, label);
    if (expected === 422) assert.equal(completed.data.error.code, "VALIDATION_ERROR", label);
  }
});

test("serves demo-flagged sessions without a cookie and switches preview to full after payment", async () => {
  try {
    const created = await createSession();
    await executeSql(`UPDATE assessment_sessions SET is_demo = true WHERE id = '${created.sessionId}'`);
    await completeCurrentSession();

    const unpaidPreview = await anonymousRequest(`/api/demo/sessions/${created.sessionId}/result`);
    assert.equal(unpaidPreview.response.status, 200);
    assert.equal(unpaidPreview.data.member, false);
    assert.equal("trajectory" in unpaidPreview.data, false);
    assert.equal("targetDate" in unpaidPreview.data, false);
    assert.equal(/"week"|"date"/.test(JSON.stringify(unpaidPreview.data)), false);

    const deniedFull = await anonymousRequest(`/api/demo/sessions/${created.sessionId}/result?view=full`);
    assert.equal(deniedFull.response.status, 402);
    assert.equal(deniedFull.data.error.code, "SUBSCRIPTION_REQUIRED");

    const paid = await request("/api/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(paid.response.status, 200);

    const full = await anonymousRequest(`/api/demo/sessions/${created.sessionId}/result`);
    assert.equal(full.response.status, 200);
    assert.equal(full.data.member, true);
    assert.ok(Array.isArray(full.data.trajectory));
    assert.equal(typeof full.data.targetDate, "string");

    const forcedPreview = await anonymousRequest(`/api/demo/sessions/${created.sessionId}/result?view=preview`);
    assert.equal(forcedPreview.response.status, 200);
    assert.equal(forcedPreview.data.member, false);
    assert.deepEqual(forcedPreview.data.previewCurve, {
      start: { bmi: full.data.bmi },
      target: { bmi: full.data.targetBmi },
    });

    const badView = await anonymousRequest(`/api/demo/sessions/${created.sessionId}/result?view=everything`);
    assert.equal(badView.response.status, 422);

    const other = await createSession();
    const hidden = await anonymousRequest(`/api/demo/sessions/${other.sessionId}/result`);
    assert.equal(hidden.response.status, 404);
    assert.equal(hidden.data.error.code, "DEMO_SESSION_NOT_FOUND");
    const malformed = await anonymousRequest("/api/demo/sessions/not-a-uuid/result");
    assert.equal(malformed.response.status, 404);
  } finally {
    // Nothing to restore: demo visibility is stored on the session row.
  }
});

test("serves the health endpoint", async () => {
  const result = await request("/api/health");
  assert.equal(result.response.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.database, "ok");
  assert.equal(result.data.service, "health-assessment-demo");
});

test("applies the PostgreSQL migration with expected tables, keys and checks", async () => {
  const tables = await queryRows<{ table_name: string }>(`SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      AND table_name IN (
        'assessment_answers', 'assessment_results', 'assessment_sessions', 'session_tokens', 'subscriptions', 'users',
        'health_consents', 'questionnaire_contacts', 'plan_catalog', 'offer_exposures', 'orders', 'payment_events', 'entitlements',
        'user_tokens', 'api_rate_limits'
      )
    ORDER BY table_name`);
  assert.deepEqual(tables.map((row) => row.table_name), [
    "api_rate_limits",
    "assessment_answers",
    "assessment_results",
    "assessment_sessions",
    "entitlements",
    "health_consents",
    "offer_exposures",
    "orders",
    "payment_events",
    "plan_catalog",
    "questionnaire_contacts",
    "session_tokens",
    "subscriptions",
    "user_tokens",
    "users",
  ]);

  const indexes = await queryRows<{ indexname: string }>(`SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND indexname IN (
      'idx_session_tokens_session', 'assessment_results_session_id_key',
      'subscriptions_user_id_key', 'idx_sessions_user_updated', 'idx_answers_session',
      'idx_user_tokens_user', 'idx_entitlements_user_status', 'idx_entitlements_session_status'
    ) ORDER BY indexname`);
  assert.equal(indexes.length, 8);

  const extensionIndexes = await queryRows<{ indexname: string }>(`SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND indexname IN (
      'health_consents_session_type_policy_key', 'questionnaire_contacts_session_id_key', 'plan_catalog_plan_key_key',
      'payment_events_provider_event_key', 'entitlements_order_key_key'
    ) ORDER BY indexname`);
  assert.equal(extensionIndexes.length, 5);

  const removedSessionScopedSubscription = await queryRows<{ indexname: string }>(`SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'subscriptions_session_id_key'`);
  assert.equal(removedSessionScopedSubscription.length, 0);

  await assert.rejects(
    executeSql("INSERT INTO assessment_sessions (id, user_id, status, version, questionnaire_version, updated_at) VALUES (gen_random_uuid(), gen_random_uuid(), 'draft', -1, 'v1', now())"),
    /version_check/,
  );
});
