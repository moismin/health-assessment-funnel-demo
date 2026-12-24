import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const newMigration = "20261224120000_user_identity_demo_and_rate_limits";

test("migrates session-scoped subscriptions and entitlements to the owning user", async () => {
  const db = new PGlite();
  try {
    await db.waitReady;
    const migrationsDirectory = new URL("../prisma/migrations/", import.meta.url);
    const names = readdirSync(migrationsDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    assert.ok(names.includes(newMigration), "new migration directory must exist");

    for (const name of names.filter((name) => name !== newMigration)) {
      await db.exec(readFileSync(new URL(`${name}/migration.sql`, migrationsDirectory), "utf8"));
    }

    const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const sessionId = "1b3aa408-ced9-4ed2-8120-96fc84b2dbe0"; // legacy demo session
    const subscriptionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const entitlementId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const plan = await db.query<{ id: string; plan_key: string; period_days: number }>("SELECT id, plan_key, period_days FROM plan_catalog ORDER BY period_days LIMIT 1");
    const planId = plan.rows[0].id;

    await db.exec(`
      INSERT INTO users (id, created_at) VALUES ('${userId}', now());
      INSERT INTO assessment_sessions (id, user_id, status, version, questionnaire_version, created_at, updated_at)
        VALUES ('${sessionId}', '${userId}', 'completed', 3, 'v2', now(), now());
      INSERT INTO subscriptions (id, session_id, status, activated_at, updated_at)
        VALUES ('${subscriptionId}', '${sessionId}', 'active', now(), now());
      INSERT INTO offer_exposures (
        id, session_id, plan_id, plan_key_snapshot, period_days_snapshot, currency,
        list_price_minor, discount_percent, final_price_minor, source, experiment_key, shown_at
      ) VALUES (
        gen_random_uuid(), '${sessionId}', '${planId}', '${plan.rows[0].plan_key}', ${plan.rows[0].period_days}, 'CNY',
        1990, 61.00, 776, 'test', 'test', now()
      );
      INSERT INTO orders (
        id, session_id, offer_exposure_id, status, provider, amount_minor, currency,
        plan_snapshot, pricing_snapshot, created_at, updated_at
      ) SELECT
        gen_random_uuid(), '${sessionId}', id, 'active', 'alipay', 776, 'CNY',
        '{}'::jsonb, '{}'::jsonb, now(), now()
        FROM offer_exposures WHERE session_id = '${sessionId}' LIMIT 1;
      INSERT INTO entitlements (id, order_id, session_id, entitlement_key, status, granted_at, content_json)
        SELECT '${entitlementId}', id, '${sessionId}', 'starter-wellness-plan', 'active', now(), '{}'::jsonb
        FROM orders WHERE session_id = '${sessionId}' LIMIT 1;
    `);

    await db.exec(readFileSync(new URL(`${newMigration}/migration.sql`, migrationsDirectory), "utf8"));

    const subscription = await db.query<{ user_id: string }>("SELECT user_id FROM subscriptions WHERE id = $1", [subscriptionId]);
    assert.equal(subscription.rows[0]?.user_id, userId);
    const entitlement = await db.query<{ user_id: string }>("SELECT user_id FROM entitlements WHERE id = $1", [entitlementId]);
    assert.equal(entitlement.rows[0]?.user_id, userId);
    const session = await db.query<{ is_demo: boolean }>("SELECT is_demo FROM assessment_sessions WHERE id = $1", [sessionId]);
    assert.equal(session.rows[0]?.is_demo, true);

    const subscriptionColumns = await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns
      WHERE table_name = 'subscriptions' ORDER BY column_name`);
    assert.deepEqual(subscriptionColumns.rows.map((row) => row.column_name), ["activated_at", "id", "status", "updated_at", "user_id"]);

    const newTables = await db.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('user_tokens', 'api_rate_limits') ORDER BY table_name`);
    assert.deepEqual(newTables.rows.map((row) => row.table_name), ["api_rate_limits", "user_tokens"]);
  } finally {
    await db.close();
  }
});
