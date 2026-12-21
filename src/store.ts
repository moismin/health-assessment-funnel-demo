import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient, type AssessmentResult as AssessmentResultRow, type AssessmentSession as AssessmentSessionRow } from "@prisma/client";
import { AppError, calculateAssessment, validateAssessment, validateStep, type AssessmentInput, type AssessmentResult } from "./domain.ts";

type StoredResult = AssessmentResult & { createdAt: string };

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function timestamp(): string {
  return new Date().toISOString();
}

function toStoredResult(row: AssessmentResultRow): StoredResult {
  return {
    bmi: Number(row.bmi),
    recommendedCalories: row.recommendedCalories,
    targetDate: row.targetDate?.toISOString().slice(0, 10) ?? null,
    trajectory: row.trajectory as unknown as AssessmentResult["trajectory"],
    algorithmVersion: row.algorithmVersion,
    inputs: row.inputs as unknown as AssessmentInput,
    createdAt: row.createdAt.toISOString(),
  };
}

export class Store {
  db: PrismaClient;

  constructor(databaseUrl = process.env.DATABASE_URL) {
    if (!databaseUrl) throw new Error("DATABASE_URL is required");
    this.db = new PrismaClient({ datasourceUrl: databaseUrl });
  }

  async close(): Promise<void> {
    await this.db.$disconnect();
  }

  async createSession(): Promise<{ token: string; session: { id: string; status: string; version: number } }> {
    const sessionId = randomUUID();
    const token = randomUUID() + randomUUID().replaceAll("-", "");
    const now = timestamp();
    const session = await this.db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: {} });
      const created = await tx.assessmentSession.create({
        data: { id: sessionId, userId: user.id, questionnaireVersion: "v1", updatedAt: new Date(now) },
      });
      await tx.sessionToken.create({ data: { tokenHash: hashToken(token), sessionId: created.id } });
      await tx.subscription.create({ data: { sessionId: created.id, updatedAt: new Date(now) } });
      return created;
    });
    return { token, session: { id: session.id, status: session.status, version: session.version } };
  }

  private async findSession(token: string | undefined): Promise<AssessmentSessionRow> {
    if (!token) throw new AppError(401, "UNAUTHENTICATED", "请先创建或恢复测评 session");
    const row = await this.db.sessionToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { session: true },
    });
    if (!row) throw new AppError(401, "UNAUTHENTICATED", "测评 session 已失效，请重新开始");
    return row.session;
  }

  async getCurrent(token: string | undefined): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    const [rows, subscription, result] = await Promise.all([
      this.db.assessmentAnswer.findMany({ where: { sessionId: session.id } }),
      this.db.subscription.findUnique({ where: { sessionId: session.id } }),
      this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } }),
    ]);
    const answers: Record<string, unknown> = {};
    for (const row of rows) answers[row.stepKey] = row.data;
    return {
      sessionId: session.id,
      status: session.status,
      version: session.version,
      questionnaireVersion: session.questionnaireVersion,
      completedSteps: Object.keys(answers).sort(),
      answers,
      subscription: subscription ? { status: subscription.status, activated_at: subscription.activatedAt?.toISOString() ?? null } : { status: "inactive", activated_at: null },
      hasResult: Boolean(result),
    };
  }

  async saveStep(token: string | undefined, step: string, raw: unknown, expectedVersion: number): Promise<Record<string, unknown>> {
    const data = validateStep(step, raw);
    const session = await this.findSession(token);
    if (session.status !== "draft") throw new AppError(409, "SESSION_COMPLETED", "已完成的测评不能继续修改");
    const now = new Date();
    try {
      return await this.db.$transaction(async (tx) => {
        const current = await tx.assessmentSession.findUnique({ where: { id: session.id } });
        if (!current) throw new AppError(401, "UNAUTHENTICATED", "测评 session 已失效，请重新开始");
        if (current.status !== "draft") throw new AppError(409, "SESSION_COMPLETED", "已完成的测评不能继续修改");
        if (current.version !== expectedVersion) {
          throw new AppError(409, "VERSION_CONFLICT", "测评已在其他页面更新，请刷新后重试", { expectedVersion, actualVersion: current.version });
        }
        const nextVersion = current.version + 1;
        await tx.assessmentAnswer.upsert({
          where: { sessionId_stepKey: { sessionId: current.id, stepKey: step as "profile" | "body" | "activity" } },
          create: { sessionId: current.id, stepKey: step as "profile" | "body" | "activity", data: data as unknown as Prisma.InputJsonValue, version: nextVersion, updatedAt: now },
          update: { data: data as unknown as Prisma.InputJsonValue, version: nextVersion, updatedAt: now },
        });
        await tx.assessmentSession.update({ where: { id: current.id }, data: { version: nextVersion, updatedAt: now } });
        return { sessionId: current.id, version: nextVersion, step, savedAt: now.toISOString() };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new AppError(409, "VERSION_CONFLICT", "测评已在其他页面更新，请刷新后重试", { expectedVersion });
      }
      throw error;
    }
  }

  async complete(token: string | undefined, expectedVersion: number, now = new Date()): Promise<StoredResult> {
    const initial = await this.findSession(token);
    const existing = await this.db.assessmentResult.findUnique({ where: { sessionId: initial.id } });
    if (initial.status === "completed" && existing) return toStoredResult(existing);
    const result = await this.db.$transaction(async (tx) => {
      const session = await tx.assessmentSession.findUnique({ where: { id: initial.id } });
      if (!session) throw new AppError(401, "UNAUTHENTICATED", "测评 session 已失效，请重新开始");
      const savedResult = await tx.assessmentResult.findUnique({ where: { sessionId: session.id } });
      if (session.status === "completed" && savedResult) return toStoredResult(savedResult);
      if (session.version !== expectedVersion) {
        throw new AppError(409, "VERSION_CONFLICT", "测评已更新，请刷新后重新提交", { expectedVersion, actualVersion: session.version });
      }
      const rows = await tx.assessmentAnswer.findMany({ where: { sessionId: session.id } });
      const partial: Record<string, unknown> = {};
      for (const row of rows) partial[row.stepKey] = row.data;
      const input = validateAssessment(partial);
      const calculated = calculateAssessment(input, now);
      const writtenAt = new Date();
      const created = await tx.assessmentResult.create({
        data: {
          sessionId: session.id,
          bmi: calculated.bmi,
          recommendedCalories: calculated.recommendedCalories,
          targetDate: calculated.targetDate ? new Date(`${calculated.targetDate}T00:00:00.000Z`) : null,
          trajectory: calculated.trajectory as unknown as Prisma.InputJsonValue,
          algorithmVersion: calculated.algorithmVersion,
          inputs: calculated.inputs as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.assessmentSession.update({ where: { id: session.id }, data: { status: "completed", version: { increment: 1 }, updatedAt: writtenAt } });
      return toStoredResult(created);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return result;
  }

  async result(token: string | undefined): Promise<{ member: boolean; result: StoredResult }> {
    const session = await this.findSession(token);
    const [row, subscription] = await Promise.all([
      this.db.assessmentResult.findUnique({ where: { sessionId: session.id } }),
      this.db.subscription.findUnique({ where: { sessionId: session.id }, select: { status: true } }),
    ]);
    if (!row) throw new AppError(409, "RESULT_NOT_READY", "请先完成测评，生成评估结果");
    return { member: subscription?.status === "active", result: toStoredResult(row) };
  }

  async pay(token: string | undefined): Promise<{ status: "active"; activatedAt: string; sessionId: string }> {
    const session = await this.findSession(token);
    const result = await this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } });
    if (!result) throw new AppError(409, "RESULT_NOT_READY", "生成测评结果后才能模拟支付");
    const now = new Date();
    const subscription = await this.db.$transaction(async (tx) => {
      const current = await tx.subscription.findUnique({ where: { sessionId: session.id } });
      if (!current) throw new AppError(500, "SUBSCRIPTION_MISSING", "测评订阅记录不存在");
      if (current.status === "active") return current;
      return tx.subscription.update({
        where: { sessionId: session.id },
        data: { status: "active", activatedAt: now, updatedAt: now },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { status: "active", activatedAt: subscription.activatedAt?.toISOString() ?? timestamp(), sessionId: session.id };
  }
}
