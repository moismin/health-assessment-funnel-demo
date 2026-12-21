-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "session_status" AS ENUM ('draft', 'completed');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('inactive', 'active');

-- CreateEnum
CREATE TYPE "assessment_step" AS ENUM ('profile', 'body', 'activity');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "session_status" NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 0,
    "questionnaire_version" TEXT NOT NULL DEFAULT 'v1',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assessment_sessions_pkey" PRIMARY KEY ("id")
);

-- Custom invariant not expressible in the current Prisma schema DSL.
ALTER TABLE "assessment_sessions" ADD CONSTRAINT "assessment_sessions_version_check" CHECK ("version" >= 0);

-- CreateTable
CREATE TABLE "session_tokens" (
    "token_hash" CHAR(64) NOT NULL,
    "session_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_tokens_pkey" PRIMARY KEY ("token_hash")
);

-- CreateTable
CREATE TABLE "assessment_answers" (
    "session_id" UUID NOT NULL,
    "step_key" "assessment_step" NOT NULL,
    "data_json" JSONB NOT NULL,
    "version" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assessment_answers_pkey" PRIMARY KEY ("session_id","step_key")
);

-- CreateTable
CREATE TABLE "assessment_results" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "bmi" DECIMAL(4,1) NOT NULL,
    "recommended_calories" INTEGER NOT NULL,
    "target_date" DATE,
    "trajectory_json" JSONB NOT NULL,
    "algorithm_version" TEXT NOT NULL,
    "inputs_json" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "status" "subscription_status" NOT NULL DEFAULT 'inactive',
    "activated_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_sessions_user_updated" ON "assessment_sessions"("user_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "session_tokens_session_id_key" ON "session_tokens"("session_id");

-- CreateIndex
CREATE INDEX "idx_answers_session" ON "assessment_answers"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_results_session_id_key" ON "assessment_results"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_session_id_key" ON "subscriptions"("session_id");

-- AddForeignKey
ALTER TABLE "assessment_sessions" ADD CONSTRAINT "assessment_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_tokens" ADD CONSTRAINT "session_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_answers" ADD CONSTRAINT "assessment_answers_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "assessment_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
