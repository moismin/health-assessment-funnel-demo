-- Session bearer tokens expire after one day and can be revoked.
ALTER TABLE "session_tokens"
  ADD COLUMN "expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "revoked_at" TIMESTAMPTZ(6);

UPDATE "session_tokens"
SET "expires_at" = "created_at" + INTERVAL '1 day'
WHERE "expires_at" IS NULL;

ALTER TABLE "session_tokens"
  ALTER COLUMN "expires_at" SET NOT NULL;

-- A session can have more than one historical token after rotation.
DROP INDEX IF EXISTS "session_tokens_session_id_key";
CREATE INDEX IF NOT EXISTS "idx_session_tokens_session" ON "session_tokens"("session_id");

-- This is a project demo offer, not a BetterMe price.
UPDATE "plan_catalog"
SET "demo_discount_percent" = 61.00
WHERE "active" = true;
