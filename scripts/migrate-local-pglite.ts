import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import nextEnv from "@next/env";
import { PGlite } from "@electric-sql/pglite";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient, type AssessmentStep } from "@prisma/client";
import type { AssessmentInput } from "../src/domain.ts";

nextEnv.loadEnvConfig(process.cwd());

const sourceDir = process.env.SOURCE_PGLITE_DIR ?? join(process.cwd(), "data", "pglite");
const targetUrl = process.env.DIRECT_URL;
const verifyOnly = process.argv.includes("--verify-only");
const recoveryPathForVerify = process.env.SESSION_RECOVERY_FILE ?? join(process.cwd(), "data", "migration-private", "session-recovery.json");
const privateDir = resolve(process.cwd(), process.env.MIGRATION_PRIVATE_DIR ?? join("data", "migration-private"));

if (!targetUrl) {
  throw new Error("请先在本机 .env.migration.local 中设置 DIRECT_URL（Prisma Postgres 的 direct / non-pooled connection string）。脚本不会打印该连接串。");
}

const targetUrlLower = targetUrl.toLowerCase();
if (targetUrlLower.includes("pooler") || targetUrlLower.includes("pgbouncer=true")) {
  throw new Error("DIRECT_URL 看起来是 pooled/PgBouncer 连接。迁移导入需使用 Prisma Console 提供的 direct connection string。");
}

type Row = Record<string, unknown>;
type DataSet = {
  users: Row[];
  sessions: Row[];
  tokens: Row[];
  answers: Row[];
  results: Row[];
  subscriptions: Row[];
};
type Counts = Record<keyof DataSet, number>;
type DataClient = Pick<PrismaClient, "user" | "assessmentSession" | "sessionToken" | "assessmentAnswer" | "assessmentResult" | "subscription">;

const tableNames: Record<keyof DataSet, string> = {
  users: "users",
  sessions: "assessment_sessions",
  tokens: "session_tokens",
  answers: "assessment_answers",
  results: "assessment_results",
  subscriptions: "subscriptions",
};

function asDate(value: unknown, field: string): Date {
  const date = value instanceof Date ? value : new Date(String(value));
  if (!Number.isFinite(date.getTime())) throw new Error(`本地 PGlite 的 ${field} 时间值无法解析`);
  return date;
}

function asNullableDate(value: unknown, field: string): Date | null {
  if (value === null || value === undefined) return null;
  const raw = String(value);
  return asDate(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00.000Z` : value, field);
}

function jsonValue(value: unknown, field: string): Prisma.InputJsonValue {
  if (value === null || value === undefined) throw new Error(`本地 PGlite 的 ${field} JSON 数据为空`);
  if (typeof value === "string") {
    try { return JSON.parse(value) as Prisma.InputJsonValue; }
    catch { throw new Error(`本地 PGlite 的 ${field} 不是有效 JSON`); }
  }
  return value as Prisma.InputJsonValue;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function recoveryFilePath(): string {
  return join(privateDir, `session-recovery-${Date.now()}.json`);
}

function backupFilePath(): string {
  return join(privateDir, `pglite-source-backup-${Date.now()}.tar.gz`);
}

function reportFilePath(): string {
  return join(privateDir, `migration-report-${Date.now()}.json`);
}

async function readSource(): Promise<{ database: PGlite; data: DataSet }> {
  const database = new PGlite(sourceDir);
  await database.waitReady;
  const tableCheck = await database.query<{ name: string | null }>(
    "SELECT to_regclass('public.assessment_sessions')::text AS name",
  );
  if (!tableCheck.rows[0]?.name) {
    await database.close();
    throw new Error(`在 ${sourceDir} 找不到 assessment_sessions 表。请确认你之前用过本项目的本地 PGlite 数据库。`);
  }
  const users = await database.query<Row>("SELECT id, created_at FROM users ORDER BY id");
  const sessions = await database.query<Row>(`SELECT id, user_id, status, version, questionnaire_version, created_at, updated_at
    FROM assessment_sessions ORDER BY id`);
  const tokens = await database.query<Row>("SELECT token_hash, session_id, created_at FROM session_tokens ORDER BY session_id");
  const answers = await database.query<Row>(`SELECT session_id, step_key, data_json, version, updated_at
    FROM assessment_answers ORDER BY session_id, step_key`);
  const results = await database.query<Row>(`SELECT id, session_id, bmi, recommended_calories, target_date, trajectory_json,
    algorithm_version, inputs_json, created_at FROM assessment_results ORDER BY session_id`);
  const subscriptions = await database.query<Row>(`SELECT id, session_id, status, activated_at, updated_at
    FROM subscriptions ORDER BY session_id`);
  return {
    database,
    data: { users: users.rows, sessions: sessions.rows, tokens: tokens.rows, answers: answers.rows, results: results.rows, subscriptions: subscriptions.rows },
  };
}

function countsFor(data: DataSet): Counts {
  return {
    users: data.users.length,
    sessions: data.sessions.length,
    tokens: data.tokens.length,
    answers: data.answers.length,
    results: data.results.length,
    subscriptions: data.subscriptions.length,
  };
}

function inferredBmiCategory(value: number, gender: string): "underweight" | "normal" | "overweight" {
  if (value < 18.5) return "underweight";
  return value < (gender === "male" ? 26 : 25) ? "normal" : "overweight";
}

function upgradedLegacyResult(row: Row): {
  bmiCategory: "underweight" | "normal" | "overweight";
  targetBmi: Prisma.Decimal;
  targetBmiCategory: "underweight" | "normal" | "overweight";
  trajectory: Prisma.InputJsonValue;
  inputs: Prisma.InputJsonValue;
} {
  const inputs = jsonValue(row.inputs_json, "assessment_results.inputs_json") as unknown as AssessmentInput;
  const heightM = Number(inputs.body.heightCm) / 100;
  const currentBmi = Number(row.bmi);
  const goalWeight = Number(inputs.body.targetWeightKg);
  if (!Number.isFinite(heightM) || heightM <= 0 || !Number.isFinite(goalWeight) || goalWeight <= 0) {
    throw new Error("旧结果缺少可用于 backfill 目标 BMI 的身高或目标体重");
  }
  const targetBmi = Math.round((goalWeight / (heightM ** 2)) * 10) / 10;
  const gender = String(inputs.profile.gender ?? "prefer_not_to_say");
  const originalTrajectory = jsonValue(row.trajectory_json, "assessment_results.trajectory_json");
  if (!Array.isArray(originalTrajectory)) throw new Error("旧结果 trajectory 不是数组，无法补入 BMI 曲线点");
  const trajectory = originalTrajectory.map((point) => {
    if (!point || typeof point !== "object" || typeof (point as Record<string, unknown>).weightKg !== "number") {
      throw new Error("旧结果 trajectory 中存在无法识别的周数据点");
    }
    const pointValue = point as Record<string, unknown>;
    return { ...pointValue, bmi: Math.round((Number(pointValue.weightKg) / (heightM ** 2)) * 10) / 10 };
  });
  return {
    bmiCategory: inferredBmiCategory(currentBmi, gender),
    targetBmi: new Prisma.Decimal(targetBmi),
    targetBmiCategory: inferredBmiCategory(targetBmi, gender),
    trajectory: trajectory as Prisma.InputJsonValue,
    inputs: inputs as unknown as Prisma.InputJsonValue,
  };
}

async function targetCounts(client: DataClient): Promise<Counts> {
  return {
    users: await client.user.count(),
    sessions: await client.assessmentSession.count(),
    tokens: await client.sessionToken.count(),
    answers: await client.assessmentAnswer.count(),
    results: await client.assessmentResult.count(),
    subscriptions: await client.subscription.count(),
  };
}

function assertSameCounts(source: Counts, target: Counts): void {
  const differences = Object.keys(source).filter((key) => source[key as keyof Counts] !== target[key as keyof Counts]);
  if (differences.length) {
    const detail = differences.map((key) => `${tableNames[key as keyof DataSet]}: local=${source[key as keyof Counts]}, Prisma Postgres=${target[key as keyof Counts]}`).join("; ");
    throw new Error(`行数核验失败：${detail}`);
  }
}

function subscriptionUserId(data: DataSet, sessionId: unknown): string {
  const session = data.sessions.find((row) => String(row.id) === String(sessionId));
  if (!session) throw new Error(`找不到 subscription 对应的 session：${String(sessionId)}`);
  return String(session.user_id);
}

async function assertSameIds(client: DataClient, data: DataSet): Promise<void> {
  const targetIds: Record<keyof DataSet, string[]> = {
    users: (await client.user.findMany({ select: { id: true }, orderBy: { id: "asc" } })).map((row) => row.id),
    sessions: (await client.assessmentSession.findMany({ select: { id: true }, orderBy: { id: "asc" } })).map((row) => row.id),
    tokens: (await client.sessionToken.findMany({ select: { sessionId: true }, orderBy: { sessionId: "asc" } })).map((row) => row.sessionId),
    answers: (await client.assessmentAnswer.findMany({ select: { sessionId: true, stepKey: true } }))
      .map((row) => `${row.sessionId}:${row.stepKey}`).sort(),
    results: (await client.assessmentResult.findMany({ select: { sessionId: true }, orderBy: { sessionId: "asc" } })).map((row) => row.sessionId),
    subscriptions: (await client.subscription.findMany({ select: { userId: true }, orderBy: { userId: "asc" } })).map((row) => row.userId),
  };
  const sourceIds: Record<keyof DataSet, string[]> = {
    users: data.users.map((row) => String(row.id)).sort(),
    sessions: data.sessions.map((row) => String(row.id)).sort(),
    tokens: data.tokens.map((row) => String(row.session_id)).sort(),
    answers: data.answers.map((row) => `${row.session_id}:${row.step_key}`).sort(),
    results: data.results.map((row) => String(row.session_id)).sort(),
    subscriptions: data.subscriptions.map((row) => subscriptionUserId(data, row.session_id)).sort(),
  };
  for (const key of Object.keys(sourceIds) as Array<keyof DataSet>) {
    if (sourceIds[key].join("\n") !== targetIds[key].join("\n")) {
      throw new Error(`主键核验失败：${tableNames[key]} 的本地 ID 与目标 ID 不一致`);
    }
  }
}

function canonicalJson(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (item instanceof Date) return item.toISOString();
    if (item instanceof Prisma.Decimal) return item.toString();
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === "object") {
      return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right)).map(([key, child]) => [key, normalize(child)]));
    }
    return item;
  };
  return JSON.stringify(normalize(value));
}

async function assertSameContent(client: DataClient, data: DataSet): Promise<void> {
  const sourceUsers = data.users.map((row) => ({
    id: String(row.id),
    createdAt: asDate(row.created_at, "users.created_at"),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const targetUsers = await client.user.findMany({ orderBy: { id: "asc" }, select: { id: true, createdAt: true } });
  if (canonicalJson(sourceUsers) !== canonicalJson(targetUsers)) throw new Error("users 内容核验失败");

  const sourceSessions = data.sessions.map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    status: String(row.status),
    version: Number(row.version),
    questionnaireVersion: String(row.questionnaire_version),
    createdAt: asDate(row.created_at, "assessment_sessions.created_at"),
    updatedAt: asDate(row.updated_at, "assessment_sessions.updated_at"),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const targetSessions = await client.assessmentSession.findMany({
    orderBy: { id: "asc" },
    select: { id: true, userId: true, status: true, version: true, questionnaireVersion: true, createdAt: true, updatedAt: true },
  });
  if (canonicalJson(sourceSessions) !== canonicalJson(targetSessions)) throw new Error("assessment_sessions 内容核验失败");

  const sourceAnswers = data.answers.map((row) => ({
    sessionId: String(row.session_id),
    stepKey: String(row.step_key),
    data: jsonValue(row.data_json, "assessment_answers.data_json"),
    version: Number(row.version),
    updatedAt: asDate(row.updated_at, "assessment_answers.updated_at"),
  })).sort((a, b) => `${a.sessionId}:${a.stepKey}`.localeCompare(`${b.sessionId}:${b.stepKey}`));
  const targetAnswers = (await client.assessmentAnswer.findMany({
    orderBy: [{ sessionId: "asc" }, { stepKey: "asc" }],
    select: { sessionId: true, stepKey: true, data: true, version: true, updatedAt: true },
  })).sort((a, b) => `${a.sessionId}:${a.stepKey}`.localeCompare(`${b.sessionId}:${b.stepKey}`));
  if (canonicalJson(sourceAnswers) !== canonicalJson(targetAnswers)) throw new Error("assessment_answers 内容核验失败");

  const sourceResults = data.results.map((row) => {
    const extra = upgradedLegacyResult(row);
    return {
      id: String(row.id),
      sessionId: String(row.session_id),
      bmi: new Prisma.Decimal(String(row.bmi)),
      ...extra,
      recommendedCalories: Number(row.recommended_calories),
      targetDate: asNullableDate(row.target_date, "assessment_results.target_date"),
      algorithmVersion: String(row.algorithm_version),
      createdAt: asDate(row.created_at, "assessment_results.created_at"),
      updatedAt: asDate(row.created_at, "assessment_results.created_at"),
      recomputedAt: null,
      lastRecomputeReason: null,
    };
  }).sort((a, b) => a.sessionId.localeCompare(b.sessionId));
  const targetResults = await client.assessmentResult.findMany({
    orderBy: { sessionId: "asc" },
    select: { id: true, sessionId: true, bmi: true, bmiCategory: true, targetBmi: true, targetBmiCategory: true, recommendedCalories: true, targetDate: true, trajectory: true, algorithmVersion: true, inputs: true, createdAt: true, updatedAt: true, recomputedAt: true, lastRecomputeReason: true },
  });
  if (canonicalJson(sourceResults) !== canonicalJson(targetResults)) throw new Error("assessment_results 内容核验失败");

  const sourceSubscriptions = data.subscriptions.map((row) => ({
    id: String(row.id),
    userId: subscriptionUserId(data, row.session_id),
    status: String(row.status),
    activatedAt: asNullableDate(row.activated_at, "subscriptions.activated_at"),
    updatedAt: asDate(row.updated_at, "subscriptions.updated_at"),
  })).sort((a, b) => a.userId.localeCompare(b.userId));
  const targetSubscriptions = await client.subscription.findMany({
    orderBy: { userId: "asc" },
    select: { id: true, userId: true, status: true, activatedAt: true, updatedAt: true },
  });
  if (canonicalJson(sourceSubscriptions) !== canonicalJson(targetSubscriptions)) throw new Error("subscriptions 内容核验失败");
}

async function assertRotatedTokens(client: DataClient, recovery: Array<{ sessionId: string; token: string }>): Promise<void> {
  const rows = await client.sessionToken.findMany({ select: { sessionId: true, tokenHash: true } });
  const actual = new Map(rows.map((row) => [row.sessionId, row.tokenHash]));
  if (rows.length !== recovery.length || recovery.some((entry) => actual.get(entry.sessionId) !== hashToken(entry.token))) {
    throw new Error("session token 恢复映射核验失败");
  }
}

function buildRecoveryTokens(data: DataSet): Array<{ sessionId: string; token: string }> {
  const sessionIdsWithToken = new Set(data.tokens.map((row) => String(row.session_id)));
  if (sessionIdsWithToken.size !== data.sessions.length) {
    throw new Error("本地 session 与 session_tokens 不是一一对应，迁移已停止，避免让旧 session 变得不可访问。");
  }
  return [...sessionIdsWithToken].sort().map((sessionId) => ({ sessionId, token: `${randomUUID()}${randomUUID().replaceAll("-", "")}` }));
}

async function importRows(client: PrismaClient, data: DataSet, recovery: Array<{ sessionId: string; token: string }>): Promise<void> {
  const tokensBySession = new Map(recovery.map((entry) => [entry.sessionId, entry.token]));
  console.log("开始导入 users …");
  await client.$transaction(async (tx) => {
    await tx.user.createMany({ data: data.users.map((row) => ({
      id: String(row.id),
      createdAt: asDate(row.created_at, "users.created_at"),
    })) });
    console.log(`users imported: ${data.users.length}`);

    await tx.assessmentSession.createMany({ data: data.sessions.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      status: String(row.status) as "draft" | "completed",
      version: Number(row.version),
      questionnaireVersion: String(row.questionnaire_version),
      createdAt: asDate(row.created_at, "assessment_sessions.created_at"),
      updatedAt: asDate(row.updated_at, "assessment_sessions.updated_at"),
    })) });
    console.log(`assessment_sessions imported: ${data.sessions.length}`);

    await tx.sessionToken.createMany({ data: data.tokens.map((row) => {
      const sessionId = String(row.session_id);
      const token = tokensBySession.get(sessionId);
      if (!token) throw new Error(`session ${sessionId} 缺少新的恢复 token`);
      return {
        tokenHash: hashToken(token),
        sessionId,
        createdAt: asDate(row.created_at, "session_tokens.created_at"),
        expiresAt: new Date(asDate(row.created_at, "session_tokens.created_at").getTime() + 24 * 60 * 60 * 1000),
      };
    }) });
    console.log(`session_tokens imported: ${data.tokens.length}`);

    await tx.assessmentAnswer.createMany({ data: data.answers.map((row) => ({
      sessionId: String(row.session_id),
      stepKey: String(row.step_key) as AssessmentStep,
      data: jsonValue(row.data_json, "assessment_answers.data_json"),
      version: Number(row.version),
      updatedAt: asDate(row.updated_at, "assessment_answers.updated_at"),
    })) });
    console.log(`assessment_answers imported: ${data.answers.length}`);

    await tx.assessmentResult.createMany({ data: data.results.map((row) => ({
      id: String(row.id),
      sessionId: String(row.session_id),
      bmi: new Prisma.Decimal(String(row.bmi)),
      ...upgradedLegacyResult(row),
      recommendedCalories: Number(row.recommended_calories),
      targetDate: asNullableDate(row.target_date, "assessment_results.target_date"),
      algorithmVersion: String(row.algorithm_version),
      createdAt: asDate(row.created_at, "assessment_results.created_at"),
      updatedAt: asDate(row.created_at, "assessment_results.created_at"),
    })) });
    console.log(`assessment_results imported: ${data.results.length}`);

    await tx.subscription.createMany({ data: data.subscriptions.map((row) => ({
      id: String(row.id),
      userId: subscriptionUserId(data, row.session_id),
      status: String(row.status) as "inactive" | "active",
      activatedAt: asNullableDate(row.activated_at, "subscriptions.activated_at"),
      updatedAt: asDate(row.updated_at, "subscriptions.updated_at"),
    })) });
    console.log(`subscriptions imported: ${data.subscriptions.length}`);

    const importedCounts = await targetCounts(tx);
    assertSameCounts(countsFor(data), importedCounts);
    await assertSameIds(tx, data);
    await assertSameContent(tx, data);
    await assertRotatedTokens(tx, recovery);
  }, { timeout: 120_000, maxWait: 20_000 });
}

async function main(): Promise<void> {
  console.log(`本地 PGlite 源目录：${sourceDir}`);
  console.log(`模式：${verifyOnly ? "只核验" : "导入并核验"}`);
  const { database: source, data } = await readSource();
  const localCounts = countsFor(data);
  // Use node-postgres adapter on this local workstation. It respects the
  // desktop's Clash fake-IP routing; Vercel uses the regular Prisma engine.
  const adapter = new PrismaPg({ connectionString: targetUrl });
  const client = new PrismaClient({ adapter });
  let recoveryPath: string | undefined;
  let backupPath: string | undefined;
  let importCommitted = false;

  try {
    if (!verifyOnly) {
      mkdirSync(privateDir, { recursive: true });
      backupPath = backupFilePath();
      const backup = await source.dumpDataDir("gzip", true);
      writeFileSync(backupPath, Buffer.from(await backup.arrayBuffer()), { flag: "wx", mode: 0o600 });
      console.log(`✓ 已在 Git 忽略的本地目录建立压缩源库备份：${backupPath}`);
      console.log("  该文件包含测评数据，不要提交或发送；迁移核验通过并决定保留策略后再自行删除。");
    }
    await client.$connect();
    const currentTargetCounts = await targetCounts(client);
    console.log(`目标业务表当前总行数：${Object.values(currentTargetCounts).reduce((total, count) => total + count, 0)}`);
    if (verifyOnly) {
      assertSameCounts(localCounts, currentTargetCounts);
      await assertSameIds(client, data);
      await assertSameContent(client, data);
      let checkedTokenRecovery = false;
      if (existsSync(recoveryPathForVerify)) {
        const recoveryPayload = JSON.parse(readFileSync(recoveryPathForVerify, "utf8")) as {
          format?: string;
          sessions?: Array<{ sessionId: string; token: string }>;
        };
        if (recoveryPayload.format !== "health-assessment-session-recovery-v1" || !Array.isArray(recoveryPayload.sessions)) {
          throw new Error("session recovery file 格式无法识别；未更改目标数据库。");
        }
        await assertRotatedTokens(client, recoveryPayload.sessions);
        checkedTokenRecovery = true;
      }
      console.log("✓ 六张业务表行数、主键和数据内容均与本地一致。");
      console.log(checkedTokenRecovery ? "✓ 恢复映射中的 session token hash 也已核验。" : "✓ session token 文件未提供；仅核验数据表，不核验 cookie 恢复凭据。");
    } else {
      if (Object.values(currentTargetCounts).some((count) => count !== 0)) {
        throw new Error("目标数据库的项目业务表不是空库。为避免覆盖或混合数据，脚本已停止；请先核对目标库，不能对现有数据直接重跑导入。");
      }
      const recovery = buildRecoveryTokens(data);
      recoveryPath = recoveryFilePath();
      const recoveryPayload = {
        format: "health-assessment-session-recovery-v1",
        generatedAt: new Date().toISOString(),
        warning: "此文件包含新 session bearer tokens，必须保密；不要发到聊天或提交到 Git。导入完成且确认不再需要恢复 session 后，可删除此文件。",
        sessions: recovery,
      };
      writeFileSync(recoveryPath, `${JSON.stringify(recoveryPayload, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
      await importRows(client, data, recovery);
      importCommitted = true;
      const importedCounts = await targetCounts(client);
      assertSameCounts(localCounts, importedCounts);
      await assertSameIds(client, data);
      await assertSameContent(client, data);
      await assertRotatedTokens(client, recovery);
      console.log("✓ 六张业务表行数核验通过：");
      for (const key of Object.keys(localCounts) as Array<keyof Counts>) {
        console.log(`  ${tableNames[key]}: ${localCounts[key]}`);
      }
      console.log("✓ session、answer、result、subscription 的 ID 核验通过。");
      console.log("✓ 用户、session、答案、结果和订阅内容核验通过；session token 已重新签发并核验 hash。");
      console.log(`✓ 已为 ${recovery.length} 个 session 轮换 session token。恢复映射保存在：${recoveryPath}`);
      console.log("  请将该文件视为凭据，不要提交 Git 或发送给别人；确认迁移和访问均正常后删除。");
      const reportPath = reportFilePath();
      writeFileSync(reportPath, `${JSON.stringify({
        completedAt: new Date().toISOString(),
        sourceDir,
        backupPath,
        counts: localCounts,
        rowsVerified: true,
        idsVerified: true,
        contentVerified: true,
        rotatedSessions: recovery.length,
        recoveryPath,
      }, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
      console.log(`✓ 迁移摘要（不含连接串和 token）：${reportPath}`);
    }
  } catch (error) {
    if (!importCommitted && recoveryPath) {
      try { await import("node:fs/promises").then(({ unlink }) => unlink(recoveryPath!)); } catch { /* keep original import error */ }
    }
    if (backupPath) console.error(`本地压缩备份已保留在：${backupPath}`);
    throw error;
  } finally {
    await client.$disconnect();
    await source.close();
  }
}

main().catch((error) => {
  console.error("数据库迁移未完成：", error instanceof Error ? error.message : "未知错误");
  process.exitCode = 1;
});
