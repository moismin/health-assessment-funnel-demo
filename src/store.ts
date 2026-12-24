import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient, type AssessmentResult as AssessmentResultRow, type AssessmentSession as AssessmentSessionRow, type ConsentStatus, type PaymentProvider } from "@prisma/client";
import { AppError, calculateAssessment, validateAssessment, validatePartialStep, validateStep, type AssessmentInput, type AssessmentResult } from "./domain.ts";

type StoredResult = AssessmentResult & { createdAt: string };
const SESSION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
// Anonymous user identity lasts longer than a single assessment session so a
// subscription and entitlements survive session expiry, logout or a new tab.
const USER_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;
// Interactive transactions against managed PostgreSQL can take several seconds
// when the database is remote. Keep a wider budget than Prisma's 5 s default so
// payment and checkout do not fail with P2028 on slower networks.
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function timestamp(): string {
  return new Date().toISOString();
}

function toStoredResult(row: AssessmentResultRow): StoredResult {
  return {
    bmi: Number(row.bmi),
    bmiCategory: row.bmiCategory as AssessmentResult["bmiCategory"],
    targetBmi: Number(row.targetBmi),
    targetBmiCategory: row.targetBmiCategory as AssessmentResult["targetBmiCategory"],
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

  constructor(databaseUrl = process.env.DATABASE_URL, client?: PrismaClient) {
    if (client) {
      this.db = client;
      return;
    }
    if (!databaseUrl) throw new Error("DATABASE_URL is required");
    this.db = new PrismaClient({ datasourceUrl: databaseUrl });
  }

  async close(): Promise<void> {
    await this.db.$disconnect();
  }

  async createSession(userToken?: string, options: { isDemo?: boolean } = {}): Promise<{ token: string; userToken: string; session: { id: string; status: string; version: number } }> {
    const sessionId = randomUUID();
    const token = randomUUID() + randomUUID().replaceAll("-", "");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TOKEN_TTL_MS);
    const created = await this.db.$transaction(async (tx) => {
      let userId: string | undefined;
      if (userToken) {
        const existing = await tx.userToken.findUnique({
          where: { tokenHash: hashToken(userToken) },
          select: { userId: true, revokedAt: true, expiresAt: true },
        });
        if (existing && !existing.revokedAt && existing.expiresAt > now) userId = existing.userId;
      }

      let issuedUserToken: string | undefined;
      if (!userId) {
        const user = await tx.user.create({ data: {} });
        issuedUserToken = randomUUID() + randomUUID().replaceAll("-", "");
        await tx.userToken.create({
          data: { tokenHash: hashToken(issuedUserToken), userId: user.id, expiresAt: new Date(now.getTime() + USER_TOKEN_TTL_MS) },
        });
        await tx.subscription.create({ data: { userId: user.id, updatedAt: now } });
        userId = user.id;
      } else {
        // Users created before user-scoped subscriptions may not have a row yet.
        await tx.subscription.upsert({
          where: { userId },
          create: { userId, updatedAt: now },
          update: {},
        });
      }

      const session = await tx.assessmentSession.create({
        data: { id: sessionId, userId, questionnaireVersion: "v2", isDemo: options.isDemo ?? false, updatedAt: now },
      });
      await tx.sessionToken.create({ data: { tokenHash: hashToken(token), sessionId: session.id, expiresAt } });
      return { session, userToken: issuedUserToken ?? userToken ?? "" };
    }, TRANSACTION_OPTIONS);
    return {
      token,
      userToken: created.userToken,
      session: { id: created.session.id, status: created.session.status, version: created.session.version },
    };
  }

  private async findSession(token: string | undefined): Promise<AssessmentSessionRow> {
    if (!token) throw new AppError(401, "UNAUTHENTICATED", "请先开始测评");
    const row = await this.db.sessionToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { session: true },
    });
    if (!row) throw new AppError(401, "UNAUTHENTICATED", "测评已失效，请重新开始");
    if (row.revokedAt || row.expiresAt <= new Date()) throw new AppError(401, "SESSION_TOKEN_EXPIRED", "测评 session token 已过期或被撤销，请重新开始");
    return row.session;
  }

  async rotateSessionToken(token: string | undefined): Promise<{ token: string; expiresAt: string }> {
    const session = await this.findSession(token);
    const nextToken = randomUUID() + randomUUID().replaceAll("-", "");
    const expiresAt = new Date(Date.now() + SESSION_TOKEN_TTL_MS);
    await this.db.$transaction(async (tx) => {
      await tx.sessionToken.updateMany({ where: { sessionId: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.sessionToken.create({ data: { tokenHash: hashToken(nextToken), sessionId: session.id, expiresAt } });
    }, TRANSACTION_OPTIONS);
    return { token: nextToken, expiresAt: expiresAt.toISOString() };
  }

  async revokeSessionToken(token: string | undefined): Promise<{ revoked: true }> {
    const session = await this.findSession(token);
    await this.db.sessionToken.updateMany({ where: { sessionId: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
    return { revoked: true };
  }

  async getCurrent(token: string | undefined): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    const [rows, subscription, result] = await Promise.all([
      this.db.assessmentAnswer.findMany({ where: { sessionId: session.id } }),
      this.db.subscription.findUnique({ where: { userId: session.userId } }),
      this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } }),
    ]);
    const contact = await this.db.questionnaireContact.findUnique({ where: { sessionId: session.id } });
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
      contact: contact ? {
        email: contact.email,
        emailConsent: contact.emailConsent,
        emailPolicyVersion: contact.emailPolicyVersion,
        countryCode: contact.countryCode,
        timezone: contact.timezone,
        lastPaymentNoticeStatus: contact.lastPaymentNoticeStatus,
        lastPaymentNoticeAt: contact.lastPaymentNoticeAt?.toISOString() ?? null,
      } : null,
      orders: await this.db.order.findMany({
        where: { sessionId: session.id },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, status: true, provider: true, amountMinor: true, currency: true, createdAt: true, paidAt: true, notificationStatus: true },
      }),
      hasResult: Boolean(result),
    };
  }

  async saveStep(token: string | undefined, step: string, raw: unknown, expectedVersion: number): Promise<Record<string, unknown>> {
    const incoming = (() => {
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const fieldCount = Object.keys(raw).length;
        const expectedCount = step === "profile" ? 5 : step === "body" ? 4 : 1;
        return fieldCount === expectedCount ? validateStep(step, raw) : validatePartialStep(step, raw);
      }
      return validateStep(step, raw);
    })();
    const session = await this.findSession(token);
    if (session.status !== "draft") throw new AppError(409, "SESSION_COMPLETED", "这份测评已经完成");
    const now = new Date();
    try {
      return await this.db.$transaction(async (tx) => {
        const current = await tx.assessmentSession.findUnique({ where: { id: session.id } });
        if (!current) throw new AppError(401, "UNAUTHENTICATED", "测评已失效，请重新开始");
        if (current.status !== "draft") throw new AppError(409, "SESSION_COMPLETED", "这份测评已经完成");
        if (current.version !== expectedVersion) {
          throw new AppError(409, "VERSION_CONFLICT", "测评已在其他页面更新，请刷新后重试", { expectedVersion, actualVersion: current.version });
        }
        const nextVersion = current.version + 1;
        const existing = await tx.assessmentAnswer.findUnique({
          where: { sessionId_stepKey: { sessionId: current.id, stepKey: step as "profile" | "body" | "activity" } },
          select: { data: true },
        });
        const previous = existing?.data && typeof existing.data === "object" && !Array.isArray(existing.data)
          ? existing.data as Record<string, unknown>
          : {};
        const merged = { ...previous, ...incoming };
        const expectedCount = step === "profile" ? 5 : step === "body" ? 4 : 1;
        const data = Object.keys(merged).length === expectedCount
          ? validateStep(step, merged)
          : validatePartialStep(step, merged);
        await tx.assessmentAnswer.upsert({
          where: { sessionId_stepKey: { sessionId: current.id, stepKey: step as "profile" | "body" | "activity" } },
          create: { sessionId: current.id, stepKey: step as "profile" | "body" | "activity", data: data as unknown as Prisma.InputJsonValue, version: nextVersion, updatedAt: now },
          update: { data: data as unknown as Prisma.InputJsonValue, version: nextVersion, updatedAt: now },
        });
        await tx.assessmentSession.update({ where: { id: current.id }, data: { version: nextVersion, updatedAt: now } });
        return { sessionId: current.id, version: nextVersion, step, savedAt: now.toISOString() };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, ...TRANSACTION_OPTIONS });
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
      if (!session) throw new AppError(401, "UNAUTHENTICATED", "测评已失效，请重新开始");
      const savedResult = await tx.assessmentResult.findUnique({ where: { sessionId: session.id } });
      if (session.status === "completed" && savedResult) return toStoredResult(savedResult);
      if (session.version !== expectedVersion) {
        throw new AppError(409, "VERSION_CONFLICT", "测评已更新，请刷新后重新提交", { expectedVersion, actualVersion: session.version });
      }
      const rows = await tx.assessmentAnswer.findMany({ where: { sessionId: session.id } });
      const partial: Record<string, unknown> = {};
      for (const row of rows) partial[row.stepKey] = row.data;
      const input = validateAssessment(partial);
      const consent = await tx.healthConsent.findFirst({
        where: { sessionId: session.id, consentType: "health_data" },
        orderBy: { createdAt: "desc" },
        select: { status: true },
      });
      if (!consent || consent.status !== "granted") {
        throw new AppError(422, "HEALTH_CONSENT_REQUIRED", "提交测评前需要先同意健康数据处理说明", { field: "health_consent" });
      }
      const calculated = calculateAssessment(input, now);
      const writtenAt = new Date();
      const created = await tx.assessmentResult.create({
        data: {
          sessionId: session.id,
          bmi: calculated.bmi,
          bmiCategory: calculated.bmiCategory,
          targetBmi: calculated.targetBmi,
          targetBmiCategory: calculated.targetBmiCategory,
          recommendedCalories: calculated.recommendedCalories,
          targetDate: calculated.targetDate ? new Date(`${calculated.targetDate}T00:00:00.000Z`) : null,
          trajectory: calculated.trajectory as unknown as Prisma.InputJsonValue,
          algorithmVersion: calculated.algorithmVersion,
          inputs: calculated.inputs as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.assessmentSession.update({ where: { id: session.id }, data: { status: "completed", version: { increment: 1 }, updatedAt: writtenAt } });
      return toStoredResult(created);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, ...TRANSACTION_OPTIONS });
    return result;
  }

  async result(token: string | undefined): Promise<{ member: boolean; result: StoredResult }> {
    const session = await this.findSession(token);
    const [row, subscription] = await Promise.all([
      this.db.assessmentResult.findUnique({ where: { sessionId: session.id } }),
      this.db.subscription.findUnique({ where: { userId: session.userId }, select: { status: true } }),
    ]);
    if (!row) throw new AppError(409, "RESULT_NOT_READY", "请先完成测评，生成评估结果");
    return { member: subscription?.status === "active", result: toStoredResult(row) };
  }

  /**
   * Read-only result lookup for the public demo endpoint. Only sessions
   * explicitly marked with `isDemo` are reachable; all others look like 404.
   * Membership is resolved from the session owner's user-level subscription.
   */
  async resultBySessionId(sessionId: string): Promise<{ member: boolean; result: StoredResult }> {
    const session = await this.db.assessmentSession.findUnique({ where: { id: sessionId }, select: { id: true, userId: true, isDemo: true } });
    if (!session || !session.isDemo) throw new AppError(404, "DEMO_SESSION_NOT_FOUND", "找不到该演示 session");
    const [row, subscription] = await Promise.all([
      this.db.assessmentResult.findUnique({ where: { sessionId: session.id } }),
      this.db.subscription.findUnique({ where: { userId: session.userId }, select: { status: true } }),
    ]);
    if (!row) throw new AppError(409, "RESULT_NOT_READY", "该演示 session 尚未完成测评");
    return { member: subscription?.status === "active", result: toStoredResult(row) };
  }

  /**
   * Lightweight mock payment callback: idempotently activates the session
   * owner's subscription. The explicit UI checkout path (offers -> orders ->
   * simulate-payment) still records payment events, orders and entitlements.
   */
  async pay(token: string | undefined): Promise<{ status: "active"; activatedAt: string; sessionId: string; userId: string }> {
    const session = await this.findSession(token);
    const result = await this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } });
    if (!result) throw new AppError(409, "RESULT_NOT_READY", "生成测评结果后才能继续支付");

    const now = new Date();
    const subscription = await this.db.$transaction(async (tx) => {
      const existing = await tx.subscription.findUnique({ where: { userId: session.userId } });
      if (!existing) {
        return tx.subscription.create({ data: { userId: session.userId, status: "active", activatedAt: now, updatedAt: now } });
      }
      if (existing.status === "active") return existing;
      return tx.subscription.update({
        where: { userId: session.userId },
        data: { status: "active", activatedAt: now, updatedAt: now },
      });
    }, TRANSACTION_OPTIONS);
    return { status: "active", activatedAt: subscription.activatedAt?.toISOString() ?? timestamp(), sessionId: session.id, userId: session.userId };
  }

  /**
   * Health-data consent is required before an assessment can be completed.
   */
  async saveHealthConsent(token: string | undefined, raw: unknown): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new AppError(422, "VALIDATION_ERROR", "health consent must be an object");
    }
    const data = raw as Record<string, unknown>;
    const extra = Object.keys(data).filter((key) => !["consentType", "policyVersion", "consentPlace", "status"].includes(key));
    if (extra.length) throw new AppError(422, "VALIDATION_ERROR", "health consent contains unsupported fields", { fields: extra });
    const consentType = typeof data.consentType === "string" ? data.consentType.trim() : "";
    const policyVersion = typeof data.policyVersion === "string" ? data.policyVersion.trim() : "";
    const consentPlace = typeof data.consentPlace === "string" ? data.consentPlace.trim() : "";
    if (!consentType || consentType.length > 120) throw new AppError(422, "VALIDATION_ERROR", "consentType is required and must be at most 120 characters", { field: "consentType" });
    if (!policyVersion || policyVersion.length > 80) throw new AppError(422, "VALIDATION_ERROR", "policyVersion is required and must be at most 80 characters", { field: "policyVersion" });
    if (!consentPlace || consentPlace.length > 120) throw new AppError(422, "VALIDATION_ERROR", "consentPlace is required and must be at most 120 characters", { field: "consentPlace" });
    const status = data.status === undefined ? "granted" : data.status;
    if (status !== "granted" && status !== "withdrawn") throw new AppError(422, "VALIDATION_ERROR", "status must be granted or withdrawn", { field: "status" });
    const now = new Date();
    const saved = await this.db.healthConsent.upsert({
      where: { sessionId_consentType_policyVersion: { sessionId: session.id, consentType, policyVersion } },
      create: { sessionId: session.id, consentType, policyVersion, consentPlace, status: status as ConsentStatus, grantedAt: status === "granted" ? now : null },
      update: { consentPlace, status: status as ConsentStatus, grantedAt: status === "granted" ? now : null },
    });
    return { id: saved.id, consentType: saved.consentType, policyVersion: saved.policyVersion, consentPlace: saved.consentPlace, status: saved.status, grantedAt: saved.grantedAt?.toISOString() ?? null };
  }

  async getHealthConsents(token: string | undefined): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    const rows = await this.db.healthConsent.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: "asc" } });
    return { consents: rows.map((row) => ({ id: row.id, consentType: row.consentType, policyVersion: row.policyVersion, consentPlace: row.consentPlace, status: row.status, grantedAt: row.grantedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() })) };
  }

  async saveContact(token: string | undefined, raw: unknown): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new AppError(422, "VALIDATION_ERROR", "contact must be an object");
    }
    const data = raw as Record<string, unknown>;
    const extra = Object.keys(data).filter((key) => !["email", "emailConsent", "countryCode", "timezone"].includes(key));
    if (extra.length) throw new AppError(422, "VALIDATION_ERROR", "contact contains unsupported fields", { fields: extra });
    const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError(422, "VALIDATION_ERROR", "请输入有效的邮箱地址", { field: "email" });
    }
    if (typeof data.emailConsent !== "boolean") {
      throw new AppError(422, "VALIDATION_ERROR", "emailConsent must be a boolean", { field: "emailConsent" });
    }
    const countryCode = data.countryCode === undefined ? null : typeof data.countryCode === "string" ? data.countryCode.trim().toUpperCase() : "";
    if (countryCode !== null && !/^[A-Z]{2}$/.test(countryCode)) {
      throw new AppError(422, "VALIDATION_ERROR", "countryCode must be a two-letter country code", { field: "countryCode" });
    }
    const timezone = data.timezone === undefined ? null : typeof data.timezone === "string" ? data.timezone.trim() : "";
    if (timezone !== null && (!timezone || timezone.length > 80)) {
      throw new AppError(422, "VALIDATION_ERROR", "timezone must be at most 80 characters", { field: "timezone" });
    }
    if (!await this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } })) {
      throw new AppError(409, "RESULT_NOT_READY", "完成测评后再保存联系邮箱");
    }
    const now = new Date();
    const saved = await this.db.questionnaireContact.upsert({
      where: { sessionId: session.id },
      create: {
        sessionId: session.id,
        email,
        emailConsent: data.emailConsent,
        emailConsentedAt: data.emailConsent ? now : null,
        emailPolicyVersion: data.emailConsent ? "mock-email-consent-v1" : null,
        countryCode,
        timezone,
        updatedAt: now,
      },
      update: {
        email,
        emailConsent: data.emailConsent,
        emailConsentedAt: data.emailConsent ? now : null,
        emailPolicyVersion: data.emailConsent ? "mock-email-consent-v1" : null,
        countryCode,
        timezone,
        updatedAt: now,
      },
    });
    return { email: saved.email, emailConsent: saved.emailConsent, countryCode: saved.countryCode, timezone: saved.timezone, savedAt: saved.updatedAt.toISOString() };
  }

  async createOfferExposure(token: string | undefined): Promise<{ offers: Array<Record<string, unknown>> }> {
    const session = await this.findSession(token);
    if (!await this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } })) {
      throw new AppError(409, "RESULT_NOT_READY", "完成测评后才能查看方案");
    }
    const plans = await this.db.planCatalog.findMany({ where: { active: true }, orderBy: { periodDays: "asc" } });
    if (plans.length < 3) throw new AppError(500, "PLAN_CATALOG_NOT_READY", "方案目录尚未初始化");
    const offers = [];
    for (const plan of plans) {
      const price = plan.demoListPriceMinor;
      const discount = Number(plan.demoDiscountPercent);
      if (price <= 0 || !Number.isFinite(discount) || discount < 0 || discount >= 100) {
        throw new AppError(500, "PLAN_PRICE_NOT_READY", "方案价格配置无效");
      }
      const finalPrice = Math.round(price * (1 - discount / 100));
      const exposure = await this.db.offerExposure.create({
        data: {
          sessionId: session.id,
          planId: plan.id,
          planKeySnapshot: plan.planKey,
          periodDaysSnapshot: plan.periodDays,
          currency: "CNY",
          listPriceMinor: price,
          discountPercent: discount,
          finalPriceMinor: finalPrice,
          source: "mock-demo",
          experimentKey: "demo-v1",
        },
      });
      offers.push({
        offerExposureId: exposure.id,
        planKey: plan.planKey,
        displayName: plan.displayName,
        periodDays: plan.periodDays,
        listPriceMinor: price,
        discountPercent: discount,
        finalPriceMinor: finalPrice,
        currency: "CNY",
        isMockPrice: true,
        content: plan.contentJson,
      });
    }
    return { offers };
  }

  async createOrder(token: string | undefined, raw: unknown): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AppError(422, "VALIDATION_ERROR", "order request must be an object");
    const data = raw as Record<string, unknown>;
    const extra = Object.keys(data).filter((key) => !["offerExposureId", "provider"].includes(key));
    if (extra.length) throw new AppError(422, "VALIDATION_ERROR", "order request contains unsupported fields", { fields: extra });
    const offerExposureId = typeof data.offerExposureId === "string" ? data.offerExposureId : "";
    const provider = data.provider;
    if (!/^[0-9a-f-]{36}$/i.test(offerExposureId)) throw new AppError(422, "VALIDATION_ERROR", "选择的方案无效", { field: "offerExposureId" });
    if (provider !== "alipay" && provider !== "wechat_pay") throw new AppError(422, "VALIDATION_ERROR", "请选择支付宝或微信支付", { field: "provider" });
    const offer = await this.db.offerExposure.findFirst({
      where: { id: offerExposureId, sessionId: session.id },
      include: { plan: true },
    });
    if (!offer) throw new AppError(404, "OFFER_NOT_FOUND", "该方案不属于当前测评或已失效");
    if (offer.expiresAt && offer.expiresAt <= new Date()) throw new AppError(409, "OFFER_EXPIRED", "该方案已过期，请重新获取方案");
    if (!await this.db.assessmentResult.findUnique({ where: { sessionId: session.id }, select: { id: true } })) {
      throw new AppError(409, "RESULT_NOT_READY", "完成测评后才能建立订单");
    }
    const now = new Date();
    const order = await this.db.$transaction(async (tx) => {
      await tx.offerExposure.update({ where: { id: offer.id }, data: { selectedAt: now } });
      return tx.order.create({
        data: {
          sessionId: session.id,
          offerExposureId: offer.id,
          status: "payment_pending",
          provider: provider as PaymentProvider,
          amountMinor: offer.finalPriceMinor,
          currency: "CNY",
          paymentIntentRef: `mock_${randomUUID()}`,
          planSnapshot: {
            planKey: offer.planKeySnapshot,
            displayName: offer.plan.displayName,
            periodDays: offer.periodDaysSnapshot,
            content: offer.plan.contentJson as Prisma.InputJsonValue,
          },
          pricingSnapshot: {
            source: "mock-demo",
            listPriceMinor: offer.listPriceMinor,
            discountPercent: offer.discountPercent.toString(),
            finalPriceMinor: offer.finalPriceMinor,
            currency: offer.currency,
            offerExposureId: offer.id,
            shownAt: offer.shownAt.toISOString(),
            expiresAt: offer.expiresAt?.toISOString() ?? null,
          },
        },
      });
    }, TRANSACTION_OPTIONS);
    return {
      orderId: order.id,
      status: order.status,
      provider: order.provider,
      amountMinor: order.amountMinor,
      currency: order.currency,
      simulated: true,
      message: "订单已创建。",
    };
  }

  async simulateOrderPayment(token: string | undefined, orderId: string): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new AppError(404, "ORDER_NOT_FOUND", "找不到该订单");
    const currentOrder = await this.db.order.findFirst({ where: { id: orderId, sessionId: session.id } });
    if (!currentOrder) throw new AppError(404, "ORDER_NOT_FOUND", "找不到该订单");
    if (!currentOrder.provider) throw new AppError(409, "ORDER_PROVIDER_MISSING", "订单没有选择支付渠道");
    const now = new Date();
    const eventId = `mock:${currentOrder.provider}:${currentOrder.id}:paid`;
    const completed = await this.db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: currentOrder.id }, include: { offerExposure: { include: { plan: true } } } });
      if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "找不到该订单");
      if (order.status === "active") return { order, alreadyPaid: true };
      if (order.status !== "payment_pending") throw new AppError(409, "ORDER_NOT_PAYABLE", "订单当前状态不允许支付");
      const contact = await tx.questionnaireContact.findUnique({ where: { sessionId: session.id } });
      const noticeStatus = contact?.email && contact.emailConsent ? "pending" as const : "suppressed" as const;
      await tx.paymentEvent.upsert({
        where: { provider_providerEventId: { provider: order.provider!, providerEventId: eventId } },
        create: {
          orderId: order.id,
          provider: order.provider!,
          providerEventId: eventId,
          eventType: "mock-payment-confirmed",
          status: "applied",
          signatureVerified: false,
          payloadJson: { simulation: true, provider: order.provider, orderId: order.id, receivedAt: now.toISOString() },
          appliedAt: now,
        },
        update: {},
      });
      const activeOrder = await tx.order.update({ where: { id: order.id }, data: { status: "active", paidAt: now, updatedAt: now, notificationStatus: noticeStatus, notificationAttemptedAt: null } });
      const subscription = await tx.subscription.findUnique({ where: { userId: session.userId } });
      if (!subscription) {
        await tx.subscription.create({ data: { userId: session.userId, status: "active", activatedAt: now, updatedAt: now } });
      } else if (subscription.status !== "active") {
        await tx.subscription.update({
          where: { userId: session.userId },
          data: { status: "active", activatedAt: now, updatedAt: now },
        });
      }
      const content = order.offerExposure.plan.contentJson as Record<string, unknown>;
      await tx.entitlement.upsert({
        where: { orderId_entitlementKey: { orderId: order.id, entitlementKey: "starter-wellness-plan" } },
        create: {
          orderId: order.id,
          userId: session.userId,
          sessionId: session.id,
          entitlementKey: "starter-wellness-plan",
          status: "active",
          contentJson: content as Prisma.InputJsonValue,
        },
        update: { status: "active", revokedAt: null, contentJson: content as Prisma.InputJsonValue },
      });
      await tx.questionnaireContact.updateMany({
        where: { sessionId: session.id },
        data: { lastPaymentNoticeStatus: noticeStatus, lastPaymentNoticeAt: now },
      });
      return { order: activeOrder, alreadyPaid: false, noticeStatus };
    }, TRANSACTION_OPTIONS);
    return {
      simulated: true,
      alreadyPaid: completed.alreadyPaid,
      orderId: completed.order.id,
      status: completed.order.status,
      provider: completed.order.provider,
      amountMinor: completed.order.amountMinor,
      currency: completed.order.currency,
      entitlementKey: "starter-wellness-plan",
      notificationStatus: completed.alreadyPaid ? "pending-or-suppressed" : completed.noticeStatus,
      message: "支付状态已更新。",
    };
  }

  async getEntitlements(token: string | undefined): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    const rows = await this.db.entitlement.findMany({
      where: { userId: session.userId },
      orderBy: { grantedAt: "asc" },
      select: { entitlementKey: true, status: true, grantedAt: true, revokedAt: true, contentJson: true },
    });
    return { entitlements: rows.map((row) => ({
      key: row.entitlementKey,
      status: row.status,
      grantedAt: row.grantedAt.toISOString(),
      revokedAt: row.revokedAt?.toISOString() ?? null,
      content: row.contentJson,
    })) };
  }

  /** Direct owner-scoped lookup; never relies on the 5-order summary list. */
  async getOrder(token: string | undefined, orderId: string): Promise<Record<string, unknown>> {
    const session = await this.findSession(token);
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new AppError(404, "ORDER_NOT_FOUND", "找不到该订单");
    const order = await this.db.order.findFirst({
      where: { id: orderId, sessionId: session.id },
      select: { id: true, status: true, provider: true, amountMinor: true, currency: true, createdAt: true, paidAt: true, notificationStatus: true },
    });
    if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "找不到该订单");
    return order;
  }

  /** Readiness check used by /api/health; verifies the database is reachable. */
  async ping(): Promise<void> {
    await this.db.$queryRaw`SELECT 1`;
  }

  /**
   * Fixed-window rate limit persisted in PostgreSQL so it is shared across
   * serverless instances. The key normally includes the client IP and route.
   */
  async consumeRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
    if (!Number.isInteger(limit) || limit < 1) throw new Error("Rate limit must be a positive integer");
    const now = new Date();
    const windowStartMs = Math.floor(now.getTime() / windowMs) * windowMs;
    const windowStart = new Date(windowStartMs);
    const rows = await this.db.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "api_rate_limits" ("key", "window_start", "count", "updated_at")
      VALUES (${key}, ${windowStart}, 1, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "api_rate_limits"."window_start" < ${windowStart} THEN 1 ELSE "api_rate_limits"."count" + 1 END,
        "window_start" = CASE WHEN "api_rate_limits"."window_start" < ${windowStart} THEN ${windowStart} ELSE "api_rate_limits"."window_start" END,
        "updated_at" = ${now}
      RETURNING "count"
    `;
    const count = Number(rows[0]?.count ?? 0);
    const retryAfterSeconds = Math.max(1, Math.ceil((windowStartMs + windowMs - now.getTime()) / 1000));
    return { allowed: count <= limit, retryAfterSeconds };
  }
}
