import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import { Client } from "pg";

nextEnv.loadEnvConfig(process.cwd());
const directUrl = process.env.DIRECT_URL;
if (!directUrl) throw new Error("DIRECT_URL 未设置，请检查本机忽略提交的 .env.migration.local。");
const lowerUrl = directUrl.toLowerCase();
if (lowerUrl.includes("pooled") || lowerUrl.includes("pooler") || lowerUrl.includes("pgbouncer=true")) {
  throw new Error("迁移必须使用 direct / non-pooled connection string，不要使用 pooled 地址。");
}

const migrationName = "20261221120000_init";
const migrationPath = fileURLToPath(new URL(`../prisma/migrations/${migrationName}/migration.sql`, import.meta.url));
const migrationSql = readFileSync(migrationPath, "utf8");
const checksum = createHash("sha256").update(migrationSql).digest("hex");
const client = new Client({ connectionString: directUrl });
// Prisma Postgres may close the remote session while this local Clash route is shutting down.
// Query errors still reject their individual promises; this prevents a late socket-close event
// from crashing Node after the transaction has committed and its results are verified.
client.on("error", () => {});

async function main(): Promise<void> {
  await client.connect();
  await client.query("BEGIN");
  try {
    const info = await client.query<{ database_name: string; server_version: string }>(
      "SELECT current_database()::text AS database_name, current_setting('server_version') AS server_version",
    );
    const existing = await client.query<{ table_name: string }>(`SELECT table_name::text AS table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('users', 'assessment_sessions', 'session_tokens', 'assessment_answers', 'assessment_results', 'subscriptions')
      ORDER BY table_name`);
    if (existing.rows.length > 0) {
      throw new Error(`目标库已有本项目业务表（${existing.rows.map((row) => row.table_name).join(", ")}），为防止重复/覆盖已停止。`);
    }

    await client.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" VARCHAR(36) NOT NULL PRIMARY KEY,
      "checksum" VARCHAR(64) NOT NULL,
      "finished_at" TIMESTAMPTZ,
      "migration_name" VARCHAR(255) NOT NULL,
      "logs" TEXT,
      "rolled_back_at" TIMESTAMPTZ,
      "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "applied_steps_count" INTEGER NOT NULL DEFAULT 0
    )`);
    const previous = await client.query<{ id: string; finished_at: Date | null }>(
      "SELECT id, finished_at FROM _prisma_migrations WHERE migration_name = $1",
      [migrationName],
    );
    if (previous.rows.length > 0) throw new Error("目标库已有同名 Prisma migration 记录；请停止并先核对 schema/migration history。");

    await client.query(migrationSql);
    await client.query(`INSERT INTO "_prisma_migrations"
      ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
      VALUES ($1, $2, now(), $3, now(), 1)`, [randomUUID(), checksum, migrationName]);
    await client.query("COMMIT");

    const tables = await client.query<{ table_name: string }>(`SELECT table_name::text AS table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name IN ('users', 'assessment_sessions', 'session_tokens', 'assessment_answers', 'assessment_results', 'subscriptions')
      ORDER BY table_name`);
    const expected = ["assessment_answers", "assessment_results", "assessment_sessions", "session_tokens", "subscriptions", "users"];
    if (JSON.stringify(tables.rows.map((row) => row.table_name)) !== JSON.stringify(expected)) {
      throw new Error(`迁移后表核验失败：实际发现 ${tables.rows.length} 张项目表。`);
    }
    const recorded = await client.query<{ migration_name: string; checksum: string; finished_at: Date | null }>(
      "SELECT migration_name, checksum, finished_at FROM _prisma_migrations WHERE migration_name = $1",
      [migrationName],
    );
    if (recorded.rows.length !== 1 || recorded.rows[0].checksum !== checksum || !recorded.rows[0].finished_at) {
      throw new Error("Prisma migration history 核验失败。");
    }

    // Print only non-secret database metadata.
    console.log(`✓ Connected database: ${info.rows[0].database_name}`);
    console.log(`✓ PostgreSQL version: ${info.rows[0].server_version}`);
    console.log(`✓ Migration applied and Prisma history recorded: ${migrationName}`);
    console.log(`✓ Verified ${tables.rows.length} application tables: ${tables.rows.map((row) => row.table_name).join(", ")}`);
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* keep the initial failure */ }
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Cloud schema setup failed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});
