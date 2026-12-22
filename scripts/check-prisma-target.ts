import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

nextEnv.loadEnvConfig(process.cwd());
const directUrl = process.env.DIRECT_URL;
if (!directUrl) throw new Error("DIRECT_URL 未设置，请检查本机忽略提交的 .env.migration.local。");

const lowerUrl = directUrl.toLowerCase();
if (lowerUrl.includes("pooled") || lowerUrl.includes("pooler") || lowerUrl.includes("pgbouncer=true")) {
  throw new Error("DIRECT_URL 看起来是 pooled / PgBouncer 地址。请在 Prisma Console 选择关闭 Connection pooling 的 direct URL。");
}

// Use the Node PostgreSQL driver adapter for this one-off local preflight. In
// this desktop network, the system Postgres endpoint is routed by Clash fake-IP;
// the Prisma native engine does not use the desktop's local HTTP CONNECT proxy.
const adapter = new PrismaPg({ connectionString: directUrl });
const prisma = new PrismaClient({ adapter });
try {
  const database = await prisma.$queryRaw<Array<{ database: string; server_version: string }>>`
    SELECT current_database()::text AS database, current_setting('server_version') AS server_version
  `;
  const tables = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name::text AS table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `;
  console.log(`连接成功；数据库：${database[0]?.database ?? "(unknown)"}；PostgreSQL：${database[0]?.server_version ?? "(unknown)"}`);
  console.log(`public schema 当前有 ${tables.length} 张表。`);
  for (const table of tables) console.log(`  ${table.table_name}`);
  const migrationTableExists = tables.some(({ table_name }) => table_name === "_prisma_migrations");
  if (migrationTableExists) {
    const migrationName = "20261221120000_init";
    const sql = readFileSync(join(process.cwd(), "prisma", "migrations", migrationName, "migration.sql"));
    const expectedChecksum = createHash("sha256").update(sql).digest("hex");
    const history = await prisma.$queryRaw<Array<{ checksum: string; finished_at: Date | null }>>`
      SELECT checksum::text AS checksum, finished_at
      FROM "_prisma_migrations"
      WHERE migration_name = ${migrationName}
    `;
    const matching = history.length === 1 && history[0].checksum === expectedChecksum && history[0].finished_at !== null;
    console.log(matching ? "✓ 初始 migration 名称、SHA-256 checksum 和完成状态均已核对。" : "✗ migration history 与本地 migration 文件不匹配，请勿再次导入。");
    if (!matching) throw new Error("Prisma migration history checksum verification failed");
  }
  const sessions = await prisma.assessmentSession.findMany({
    orderBy: { id: "asc" },
    select: { id: true, status: true, subscription: { select: { status: true } }, result: { select: { id: true } } },
  });
  if (sessions.length > 0) {
    console.log(`当前有 ${sessions.length} 个 session（只列 session ID / 状态，不输出 session token）：`);
    for (const session of sessions) {
      console.log(`  ${session.id} | ${session.status} | subscription=${session.subscription?.status ?? "missing"} | result=${session.result ? "yes" : "no"}`);
    }
  }
  const applicationTables = tables.filter(({ table_name }) => [
    "users",
    "assessment_sessions",
    "session_tokens",
    "assessment_answers",
    "assessment_results",
    "subscriptions",
  ].includes(table_name));
  if (applicationTables.length) {
    console.log("注意：目标库已经存在本项目业务表；导入脚本会再次检查数据并在非空时停止。");
  } else {
    console.log("尚未发现本项目业务表；可接着执行 prisma migrate deploy。");
  }
} finally {
  await prisma.$disconnect();
}
