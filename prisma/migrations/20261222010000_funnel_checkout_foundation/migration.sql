-- CreateEnum
CREATE TYPE "consent_status" AS ENUM ('granted', 'withdrawn');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('draft', 'pricing_locked', 'payment_pending', 'paid', 'fulfillment_pending', 'active', 'payment_failed', 'canceled', 'refunded');

-- CreateEnum
CREATE TYPE "payment_provider" AS ENUM ('alipay', 'wechat_pay');

-- CreateEnum
CREATE TYPE "payment_event_status" AS ENUM ('received', 'verified', 'rejected', 'applied');

-- CreateEnum
CREATE TYPE "contact_delivery_status" AS ENUM ('pending', 'sent', 'failed', 'suppressed');

-- AlterTable
ALTER TABLE "assessment_results" ADD COLUMN     "bmi_category" VARCHAR(20),
ADD COLUMN     "last_recompute_reason" VARCHAR(80),
ADD COLUMN     "recomputed_at" TIMESTAMPTZ(6),
ADD COLUMN     "target_bmi" DECIMAL(4,1),
ADD COLUMN     "target_bmi_category" VARCHAR(20),
ADD COLUMN     "updated_at" TIMESTAMPTZ(6);

-- Backfill results imported by v1 before enforcing the expanded result contract.
-- BMI category rules here are demo display assumptions, not clinical thresholds.
UPDATE "assessment_results" AS r
SET "bmi_category" = CASE
      WHEN r."bmi" < 18.5 THEN 'underweight'
      WHEN r."bmi" < CASE WHEN r."inputs_json" #>> '{profile,gender}' = 'male' THEN 26 ELSE 25 END THEN 'normal'
      ELSE 'overweight'
    END,
    "target_bmi" = ROUND(
      COALESCE(NULLIF(r."inputs_json" #>> '{body,targetWeightKg}', '')::NUMERIC,
               NULLIF(r."inputs_json" #>> '{body,weightKg}', '')::NUMERIC)
      / POWER(NULLIF(r."inputs_json" #>> '{body,heightCm}', '')::NUMERIC / 100, 2),
      1
    ),
    "target_bmi_category" = CASE
      WHEN (
        COALESCE(NULLIF(r."inputs_json" #>> '{body,targetWeightKg}', '')::NUMERIC,
                 NULLIF(r."inputs_json" #>> '{body,weightKg}', '')::NUMERIC)
        / POWER(NULLIF(r."inputs_json" #>> '{body,heightCm}', '')::NUMERIC / 100, 2)
      ) < 18.5 THEN 'underweight'
      WHEN (
        COALESCE(NULLIF(r."inputs_json" #>> '{body,targetWeightKg}', '')::NUMERIC,
                 NULLIF(r."inputs_json" #>> '{body,weightKg}', '')::NUMERIC)
        / POWER(NULLIF(r."inputs_json" #>> '{body,heightCm}', '')::NUMERIC / 100, 2)
      ) < CASE WHEN r."inputs_json" #>> '{profile,gender}' = 'male' THEN 26 ELSE 25 END THEN 'normal'
      ELSE 'overweight'
    END,
    "updated_at" = COALESCE(r."updated_at", r."created_at");

UPDATE "assessment_results" AS r
SET "trajectory_json" = COALESCE((
  SELECT JSONB_AGG(
    point || JSONB_BUILD_OBJECT(
      'bmi', ROUND(((point ->> 'weightKg')::NUMERIC / POWER(NULLIF(r."inputs_json" #>> '{body,heightCm}', '')::NUMERIC / 100, 2))::NUMERIC, 1)
    ) ORDER BY ordinal
  )
  FROM JSONB_ARRAY_ELEMENTS(r."trajectory_json") WITH ORDINALITY AS item(point, ordinal)
  WHERE JSONB_TYPEOF(point) = 'object' AND NULLIF(point ->> 'weightKg', '') IS NOT NULL
), '[]'::JSONB)
WHERE JSONB_TYPEOF(r."trajectory_json") = 'array'
  AND NULLIF(r."inputs_json" #>> '{body,heightCm}', '')::NUMERIC > 0;

ALTER TABLE "assessment_results"
  ALTER COLUMN "bmi_category" SET NOT NULL,
  ALTER COLUMN "target_bmi" SET NOT NULL,
  ALTER COLUMN "target_bmi_category" SET NOT NULL,
  ALTER COLUMN "updated_at" SET NOT NULL;

-- CreateTable
CREATE TABLE "health_consents" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "consent_type" TEXT NOT NULL,
    "policy_version" TEXT NOT NULL,
    "consent_place" TEXT NOT NULL,
    "granted_at" TIMESTAMPTZ(6),
    "status" "consent_status" NOT NULL DEFAULT 'granted',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "health_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questionnaire_contacts" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "email" TEXT,
    "email_consent" BOOLEAN NOT NULL DEFAULT false,
    "email_consented_at" TIMESTAMPTZ(6),
    "email_policy_version" TEXT,
    "country_code" VARCHAR(2),
    "timezone" VARCHAR(80),
    "last_payment_notice_status" "contact_delivery_status",
    "last_payment_notice_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "questionnaire_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_catalog" (
    "id" UUID NOT NULL,
    "plan_key" VARCHAR(80) NOT NULL,
    "period_days" INTEGER NOT NULL,
    "display_name" VARCHAR(160) NOT NULL,
    "content_json" JSONB NOT NULL,
    "demo_list_price_minor" INTEGER NOT NULL DEFAULT 0,
    "demo_discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_catalog_pkey" PRIMARY KEY ("id")
);

-- Mark these amounts as demo values; they are not BetterMe prices or a live offer.
INSERT INTO "plan_catalog" ("id", "plan_key", "period_days", "display_name", "content_json", "demo_list_price_minor", "demo_discount_percent") VALUES
  ('11111111-1111-4111-8111-111111111101', 'starter_1w', 7, '7 天习惯计划（演示）', '{"diet":"规律三餐，优先安排蔬菜、蛋白质和适量主食。","exercise":"每周进行舒适强度的活动，结合恢复与拉伸。","note":"概念内容，不是个性化处方。"}'::JSONB, 1990, 0),
  ('11111111-1111-4111-8111-111111111104', 'balance_4w', 28, '4 周习惯计划（演示）', '{"diet":"记录日常饮食，逐步建立规律饮食习惯。","exercise":"逐步安排每周活动与恢复日。","note":"概念内容，不是个性化处方。"}'::JSONB, 5990, 0),
  ('11111111-1111-4111-8111-111111111112', 'complete_12w', 84, '12 周习惯计划（演示）', '{"diet":"通过稳定的饮食习惯支持长期目标。","exercise":"以循序渐进和安全恢复为原则安排活动。","note":"概念内容，不是个性化处方。"}'::JSONB, 12990, 0);

-- CreateTable
CREATE TABLE "offer_exposures" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_key_snapshot" VARCHAR(80) NOT NULL,
    "period_days_snapshot" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'CNY',
    "list_price_minor" INTEGER NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL,
    "final_price_minor" INTEGER NOT NULL,
    "source" VARCHAR(80) NOT NULL,
    "experiment_key" VARCHAR(120),
    "shown_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "selected_at" TIMESTAMPTZ(6),

    CONSTRAINT "offer_exposures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "offer_exposure_id" UUID NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'pricing_locked',
    "provider" "payment_provider",
    "amount_minor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'CNY',
    "plan_snapshot" JSONB NOT NULL,
    "pricing_snapshot" JSONB NOT NULL,
    "payment_intent_ref" VARCHAR(180),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "notification_status" "contact_delivery_status",
    "notification_attempted_at" TIMESTAMPTZ(6),

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "provider" "payment_provider" NOT NULL,
    "provider_event_id" VARCHAR(180) NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "status" "payment_event_status" NOT NULL DEFAULT 'received',
    "signature_verified" BOOLEAN NOT NULL DEFAULT false,
    "payload_json" JSONB NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_at" TIMESTAMPTZ(6),

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlements" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "entitlement_key" VARCHAR(100) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'active',
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "content_json" JSONB NOT NULL,

    CONSTRAINT "entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_health_consents_session_created" ON "health_consents"("session_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "health_consents_session_type_policy_key" ON "health_consents"("session_id", "consent_type", "policy_version");

-- CreateIndex
CREATE UNIQUE INDEX "questionnaire_contacts_session_id_key" ON "questionnaire_contacts"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_catalog_plan_key_key" ON "plan_catalog"("plan_key");

-- CreateIndex
CREATE INDEX "idx_offer_exposures_session_shown" ON "offer_exposures"("session_id", "shown_at");

-- CreateIndex
CREATE INDEX "idx_orders_session_created" ON "orders"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_orders_status_updated" ON "orders"("status", "updated_at");

-- CreateIndex
CREATE INDEX "idx_payment_events_order_received" ON "payment_events"("order_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_events_provider_event_key" ON "payment_events"("provider", "provider_event_id");

-- CreateIndex
CREATE INDEX "idx_entitlements_session_status" ON "entitlements"("session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "entitlements_order_key_key" ON "entitlements"("order_id", "entitlement_key");

-- AddForeignKey
ALTER TABLE "health_consents" ADD CONSTRAINT "health_consents_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questionnaire_contacts" ADD CONSTRAINT "questionnaire_contacts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_exposures" ADD CONSTRAINT "offer_exposures_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plan_catalog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_exposures" ADD CONSTRAINT "offer_exposures_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_offer_exposure_id_fkey" FOREIGN KEY ("offer_exposure_id") REFERENCES "offer_exposures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
