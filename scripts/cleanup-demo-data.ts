import { Prisma } from "@prisma/client";
import { openStore } from "./connect-store.ts";

const apply = process.argv.includes("--apply");
const draftDays = Number(process.env.CLEANUP_DRAFT_DAYS ?? 7);
const rateLimitHours = Number(process.env.CLEANUP_RATE_LIMIT_HOURS ?? 24);
if (!Number.isFinite(draftDays) || draftDays <= 0) throw new Error("CLEANUP_DRAFT_DAYS must be a positive number");
if (!Number.isFinite(rateLimitHours) || rateLimitHours <= 0) throw new Error("CLEANUP_RATE_LIMIT_HOURS must be a positive number");

const now = new Date();
const draftCutoff = new Date(now.getTime() - draftDays * 24 * 60 * 60 * 1000);
const rateLimitCutoff = new Date(now.getTime() - rateLimitHours * 60 * 60 * 1000);

const { store, close } = await openStore();
try {
  const db = store.db;
  const draftWhere: Prisma.AssessmentSessionWhereInput = {
    status: "draft",
    isDemo: false,
    updatedAt: { lt: draftCutoff },
  };
  const sessionTokenWhere: Prisma.SessionTokenWhereInput = { expiresAt: { lt: now } };
  const userTokenWhere: Prisma.UserTokenWhereInput = {
    OR: [{ expiresAt: { lt: now } }, { revokedAt: { not: null } }],
  };
  const rateLimitWhere: Prisma.ApiRateLimitWhereInput = { windowStart: { lt: rateLimitCutoff } };

  const counts = apply
    ? {
        draftSessions: (await db.assessmentSession.deleteMany({ where: draftWhere })).count,
        expiredSessionTokens: (await db.sessionToken.deleteMany({ where: sessionTokenWhere })).count,
        expiredUserTokens: (await db.userToken.deleteMany({ where: userTokenWhere })).count,
        oldRateLimits: (await db.apiRateLimit.deleteMany({ where: rateLimitWhere })).count,
      }
    : {
        draftSessions: await db.assessmentSession.count({ where: draftWhere }),
        expiredSessionTokens: await db.sessionToken.count({ where: sessionTokenWhere }),
        expiredUserTokens: await db.userToken.count({ where: userTokenWhere }),
        oldRateLimits: await db.apiRateLimit.count({ where: rateLimitWhere }),
      };

  console.log(apply ? "已执行清理：" : "预演（未写入；加 --apply 执行）：");
  console.log(JSON.stringify({
    ...counts,
    draftOlderThanDays: draftDays,
    rateLimitsOlderThanHours: rateLimitHours,
    demoAndPaidSessionsPreserved: true,
  }, null, 2));
} finally {
  await close();
}
