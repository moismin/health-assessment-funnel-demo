import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import { Client } from "pg";

nextEnv.loadEnvConfig(process.cwd());
const directUrl = process.env.DIRECT_URL;
if (!directUrl) throw new Error("DIRECT_URL 未设置，请检查 .env.migration.local。");
if (/pooler|pgbouncer=true/i.test(directUrl)) throw new Error("请使用 direct/non-pooled connection string。");

const migrationDir = join(process.cwd(), "prisma", "migrations", "20261222010000_funnel_checkout_foundation");
const migrationName = basename(migrationDir);
const migrationPath = join(migrationDir, "migration.sql");
const migrationSql = readFileSync(migrationPath, "utf8");
const checksum = createHash("sha256").update(migrationSql).digest("hex");
const client = new Client({ connectionString: directUrl });
client.on("error", () => {});

async function main(): Promise<void> {
  await client.connect();
  try {
    const historyResult = await client.query<{ migration_name: string; checksum: string; finished_at: Date | null }>(
      `SELECT migration_name, checksum, finished_at FROM "_prisma_migrations" ORDER BY started_at`,
    );
    const history = historyResult.rows;
    const existing = history.find((row) => row.migration_name === migrationName);
    if (existing) {
      if (existing.checksum !== checksum || !existing.finished_at) throw new Error(`目标库已有不一致的 ${migrationName} migration 记录`);
      console.log(`✓ ${migrationName} 已经应用，无需重复执行。`);
      return;
    }
    if (!history.some((row) => row.migration_name === "20261221120000_init" && row.finished_at)) {
      throw new Error("目标库缺少已完成的初始 migration；请先检查数据库历史。");
    }
    const businessTables = await client.query<{ table_name: string }>(`SELECT table_name::text AS table_name
      FROM information_schema.tables WHERE table_schema='public'
      AND table_name IN ('users','assessment_sessions','assessment_results','health_consents','orders')`);
    if (businessTables.rows.some((row) => ["health_consents", "orders"].includes(row.table_name))) {
      throw new Error("目标库看起来已经部分应用了扩展 schema；为避免继续破坏，脚本停止。");
    }

    await client.query("BEGIN");
    try {
      await client.query(migrationSql);
      await client.query(`INSERT INTO "_prisma_migrations"
        ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
        VALUES (gen_random_uuid()::text, $1, now(), $2, now(), 1)`, [checksum, migrationName]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }

    const tables = await client.query<{ table_name: string }>(`SELECT table_name::text AS table_name
      FROM information_schema.tables WHERE table_schema='public'
      AND table_name IN ('health_consents','questionnaire_contacts','plan_catalog','offer_exposures','orders','payment_events','entitlements')
      ORDER BY table_name`);
    if (tables.rows.length !== 7) throw new Error(`扩展表核验失败，期待 7 张表，得到 ${tables.rows.length} 张`);
    console.log(`✓ 已应用 ${migrationName}`);
    console.log(`✓ 扩展表核验通过：${tables.rows.map((row) => row.table_name).join(", ")}`);
    console.log("✓ 旧 assessment_results 已完成 BMI 分类、目标 BMI 与轨迹点 backfill。");
    console.log("✓ 三个 demo PlanCatalog 方案已初始化（仅演示价格，不是竞品真实报价）。");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("扩展数据库迁移失败：", error instanceof Error ? error.message : "未知错误");
  process.exitCode = 1;
});
