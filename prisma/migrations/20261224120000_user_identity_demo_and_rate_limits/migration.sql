-- Long-lived anonymous user identity. A user can own many assessment sessions
-- and keeps a subscription / entitlements across sessions.
CREATE TABLE "user_tokens" (
    "token_hash" CHAR(64) NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "user_tokens_pkey" PRIMARY KEY ("token_hash")
);

CREATE INDEX "idx_user_tokens_user" ON "user_tokens"("user_id");

ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Move subscriptions from session scope to user scope. Before this migration
-- each session created its own anonymous user, so session -> user is 1:1.
ALTER TABLE "subscriptions" ADD COLUMN "user_id" UUID;

UPDATE "subscriptions" s
SET "user_id" = ss."user_id"
FROM "assessment_sessions" ss
WHERE ss."id" = s."session_id";

DELETE FROM "subscriptions" WHERE "user_id" IS NULL;

INSERT INTO "subscriptions" ("id", "user_id", "status", "updated_at")
SELECT gen_random_uuid(), u."id", 'inactive', CURRENT_TIMESTAMP
FROM "users" u
WHERE NOT EXISTS (SELECT 1 FROM "subscriptions" s WHERE s."user_id" = u."id");

ALTER TABLE "subscriptions" ALTER COLUMN "user_id" SET NOT NULL;

DROP INDEX "subscriptions_session_id_key";

ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_session_id_fkey";

ALTER TABLE "subscriptions" DROP COLUMN "session_id";

CREATE UNIQUE INDEX "subscriptions_user_id_key" ON "subscriptions"("user_id");

ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Entitlements become user-owned. session_id is kept as the originating session.
ALTER TABLE "entitlements" ADD COLUMN "user_id" UUID;

UPDATE "entitlements" e
SET "user_id" = ss."user_id"
FROM "assessment_sessions" ss
WHERE ss."id" = e."session_id";

DELETE FROM "entitlements" WHERE "user_id" IS NULL;

ALTER TABLE "entitlements" ALTER COLUMN "user_id" SET NOT NULL;

CREATE INDEX "idx_entitlements_user_status" ON "entitlements"("user_id", "status");

ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Explicit demo flag instead of hard-coded allowlists in application code.
ALTER TABLE "assessment_sessions" ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false;

UPDATE "assessment_sessions"
SET "is_demo" = true
WHERE "id" IN (
    '1b3aa408-ced9-4ed2-8120-96fc84b2dbe0',
    '90d45988-6aff-49f2-9b0f-6881e920377e',
    '96b4a534-2a2d-4871-84d1-cb1c390d9565',
    '3c5da504-e8f8-4124-aa83-72249da4b725'
);

-- Best-effort fixed-window rate limiting, shared by all serverless instances.
CREATE TABLE "api_rate_limits" (
    "key" VARCHAR(200) NOT NULL,
    "window_start" TIMESTAMPTZ(6) NOT NULL,
    "count" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "api_rate_limits_pkey" PRIMARY KEY ("key")
);
