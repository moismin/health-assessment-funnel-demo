import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    await localDatabase.exec(readFileSync(new URL("../prisma/migrations/20261221120000_init/migration.sql", import.meta.url), "utf8"));
    await localDatabase.exec(readFileSync(new URL("../prisma/migrations/20261222010000_funnel_checkout_foundation/migration.sql", import.meta.url), "utf8"));
    await localDatabase.exec(readFileSync(new URL("../prisma/migrations/20261223010000_session_token_lifecycle_and_discount/migration.sql", import.meta.url), "utf8"));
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
  // Each test creates a fresh session in a disposable database.
  cookie = "";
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
  if (cookie && !headers.has("Cookie")) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const newCookie = response.headers.get("set-cookie");
  if (newCookie) cookie = newCookie.split(";")[0];
  const data = await response.json().catch(() => null);
  return { response, data };
}

async function createSession(): Promise<void> {
  const result = await request("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(result.response.status, 201);
  assert.ok(cookie.startsWith("assessment_session="));
}

async function save(step: string, data: unknown, version: number): Promise<{ response: Response; data: any }> {
  return request(`/api/sessions/current/steps/${step}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data, version }),
  });
}

async function finishAssessment(): Promise<void> {
  let version = 0;
  const steps = [
    ["profile", { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" }],
    ["body", { age: 28, heightCm: 168, weightKg: 70, targetWeightKg: 64 }],
    ["activity", { frequency: "moderate" }],
  ] as const;
  for (const [step, data] of steps) {
    const result = await save(step, data, version);
    assert.equal(result.response.status, 200);
    version = result.data.version;
  }
  const completed = await request("/api/sessions/current/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
  assert.equal(completed.response.status, 201);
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

  const repeated = await request(`/api/orders/${createdOrder.data.orderId}/simulate-payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(repeated.response.status, 200);
  assert.equal(repeated.data.alreadyPaid, true);
});

test("serves the health endpoint", async () => {
  const result = await request("/api/health");
  assert.equal(result.response.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.service, "health-assessment-demo");
});

test("applies the PostgreSQL migration with expected tables, keys and checks", async () => {
  const tables = await queryRows<{ table_name: string }>(`SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      AND table_name IN (
        'assessment_answers', 'assessment_results', 'assessment_sessions', 'session_tokens', 'subscriptions', 'users',
        'health_consents', 'questionnaire_contacts', 'plan_catalog', 'offer_exposures', 'orders', 'payment_events', 'entitlements'
      )
    ORDER BY table_name`);
  assert.deepEqual(tables.map((row) => row.table_name), [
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
    "users",
  ]);

  const indexes = await queryRows<{ indexname: string }>(`SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND indexname IN (
      'idx_session_tokens_session', 'assessment_results_session_id_key',
      'subscriptions_session_id_key', 'idx_sessions_user_updated', 'idx_answers_session'
    ) ORDER BY indexname`);
  assert.equal(indexes.length, 5);

  const extensionIndexes = await queryRows<{ indexname: string }>(`SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND indexname IN (
      'health_consents_session_type_policy_key', 'questionnaire_contacts_session_id_key', 'plan_catalog_plan_key_key',
      'payment_events_provider_event_key', 'entitlements_order_key_key'
    ) ORDER BY indexname`);
  assert.equal(extensionIndexes.length, 5);

  await assert.rejects(
    executeSql("INSERT INTO assessment_sessions (id, user_id, status, version, questionnaire_version, updated_at) VALUES (gen_random_uuid(), gen_random_uuid(), 'draft', -1, 'v1', now())"),
    /version_check/,
  );
});
