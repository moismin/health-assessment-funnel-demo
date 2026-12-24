import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import { Client } from "pg";

nextEnv.loadEnvConfig(process.cwd());
const directUrl = process.env.DIRECT_URL;
if (!directUrl) throw new Error("DIRECT_URL 未设置，请检查本机 .env.migration.local。");
if (/pooler|pgbouncer=true/i.test(directUrl)) throw new Error("请使用 direct/non-pooled connection string。");

const migrationsRoot = fileURLToPath(new URL("../prisma/migrations/", import.meta.url));
const migrationNames = readdirSync(migrationsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

function checksumOf(name: string): string {
  return createHash("sha256").update(readFileSync(join(migrationsRoot, name, "migration.sql"))).digest("hex");
}

const client = new Client({ connectionString: directUrl });
client.on("error", () => {});

async function main(): Promise<void> {
  await client.connect();
  try {
    const historyResult = await client.query<{ migration_name: string; checksum: string; finished_at: Date | null; rolled_back_at: Date | null }>(
      `SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at`,
    );
    const applied = new Map(historyResult.rows.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => [row.migration_name, row.checksum]));
    const pending = migrationNames.filter((name) => !applied.has(name));

    if (pending.length === 0) {
      console.log("✓ 所有本地 migration 均已应用。");
      return;
    }
    for (const name of migrationNames) {
      if (!applied.has(name)) continue;
      if (applied.get(name) !== checksumOf(name)) {
        throw new Error(`已应用的 migration ${name} 与本地文件 checksum 不一致；停止，请人工检查。`);
      }
    }

    for (const name of pending) {
      const sql = readFileSync(join(migrationsRoot, name, "migration.sql"), "utf8");
      const checksum = checksumOf(name);
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO "_prisma_migrations"
            ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
            VALUES ($1, $2, now(), $3, now(), 1)`,
          [randomUUID(), checksum, name],
        );
        await client.query("COMMIT");
        console.log(`✓ 已应用 ${name}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }

    const tables = await client.query<{ count: string }>(`SELECT count(*)::text AS count FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
    console.log(`✓ 当前 public schema 共 ${tables.rows[0]?.count ?? "?"} 张表（含 _prisma_migrations）。`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("云端 migration 应用失败：", error instanceof Error ? error.message : "未知错误");
  process.exitCode = 1;
});
