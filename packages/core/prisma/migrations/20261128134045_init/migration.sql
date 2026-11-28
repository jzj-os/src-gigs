-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('unknown', 'logged_in', 'logged_out', 'challenge');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('running', 'succeeded', 'partial', 'failed');

-- CreateEnum
CREATE TYPE "OpportunityStatus" AS ENUM ('new', 'following', 'watching', 'accepted', 'rejected', 'expired', 'completed');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('none', 'queued', 'running', 'done', 'failed', 'needs_review', 'skipped');

-- CreateEnum
CREATE TYPE "Category" AS ENUM ('development', 'automation', 'other', 'unknown');

-- CreateEnum
CREATE TYPE "Recommendation" AS ENUM ('strong_yes', 'yes', 'maybe', 'no');

-- CreateEnum
CREATE TYPE "AnalysisType" AS ENUM ('classification', 'project', 'automation');

-- CreateEnum
CREATE TYPE "AnalysisRunStatus" AS ENUM ('running', 'succeeded', 'failed');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('in_progress', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('pending', 'sent', 'failed', 'dead', 'skipped');

-- CreateTable
CREATE TABLE "settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "preference" JSONB NOT NULL,
    "policy" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_heartbeats" (
    "id" TEXT NOT NULL,
    "beat_at" TIMESTAMPTZ(3) NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "worker_heartbeats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sources" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "schedule_enabled" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL,
    "session_status" "SessionStatus" NOT NULL DEFAULT 'unknown',
    "paused_reason" TEXT,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "last_collected_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_tasks" (
    "id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'running',
    "items_found" INTEGER NOT NULL DEFAULT 0,
    "items_created" INTEGER NOT NULL DEFAULT 0,
    "items_updated" INTEGER NOT NULL DEFAULT 0,
    "items_skipped" INTEGER NOT NULL DEFAULT 0,
    "detail_failed" INTEGER NOT NULL DEFAULT 0,
    "pages_visited" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "collection_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunities" (
    "id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "source_external_id" TEXT,
    "source_url" TEXT,
    "fingerprint" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "duplicate_of_id" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "detail_text" TEXT,
    "raw_payload" JSONB,
    "budget_min_cents" INTEGER,
    "budget_max_cents" INTEGER,
    "budget_text" TEXT,
    "duration_days" INTEGER,
    "published_at" TIMESTAMPTZ(3),
    "deadline_at" TIMESTAMPTZ(3),
    "tags" TEXT[],
    "user_edited_fields" TEXT[],
    "category" "Category" NOT NULL DEFAULT 'unknown',
    "category_by_user" BOOLEAN NOT NULL DEFAULT false,
    "prefilter_reason" TEXT,
    "status" "OpportunityStatus" NOT NULL DEFAULT 'new',
    "analysis_status" "AnalysisStatus" NOT NULL DEFAULT 'none',
    "analysis_error" TEXT,
    "latest_score_id" UUID,
    "latest_score" INTEGER,
    "latest_recommendation" "Recommendation",
    "latest_hourly_cents" INTEGER,
    "analyzed_content_hash" TEXT,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analyses" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "type" "AnalysisType" NOT NULL,
    "status" "AnalysisRunStatus" NOT NULL DEFAULT 'running',
    "result" JSONB,
    "raw_output" TEXT,
    "user_prompt" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "skill_version" TEXT NOT NULL,
    "prompt_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cost_usd" DOUBLE PRECISION,
    "duration_ms" INTEGER,
    "error_code" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scores" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "total_score" INTEGER NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "recommendation" "Recommendation" NOT NULL,
    "breakdown" JSONB NOT NULL,
    "economics" JSONB NOT NULL,
    "input_snapshot" JSONB NOT NULL,
    "scoring_version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisions" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "from_status" "OpportunityStatus" NOT NULL,
    "to_status" "OpportunityStatus" NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "actor" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "execution_records" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "contract_cents" INTEGER,
    "platform_fee_cents" INTEGER NOT NULL DEFAULT 0,
    "tool_cost_cents" INTEGER NOT NULL DEFAULT 0,
    "other_cost_cents" INTEGER NOT NULL DEFAULT 0,
    "actual_hours" DOUBLE PRECISION,
    "delivery_status" "DeliveryStatus" NOT NULL DEFAULT 'in_progress',
    "review_notes" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "execution_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_retry_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sources_code_key" ON "sources"("code");

-- CreateIndex
CREATE INDEX "collection_tasks_source_id_started_at_idx" ON "collection_tasks"("source_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "opportunities_fingerprint_idx" ON "opportunities"("fingerprint");

-- CreateIndex
CREATE INDEX "opportunities_status_latest_score_idx" ON "opportunities"("status", "latest_score" DESC);

-- CreateIndex
CREATE INDEX "opportunities_analysis_status_idx" ON "opportunities"("analysis_status");

-- CreateIndex
CREATE INDEX "opportunities_published_at_idx" ON "opportunities"("published_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "opportunities_source_id_source_external_id_key" ON "opportunities"("source_id", "source_external_id");

-- CreateIndex
CREATE INDEX "analyses_opportunity_id_created_at_idx" ON "analyses"("opportunity_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "analyses_created_at_idx" ON "analyses"("created_at");

-- CreateIndex
CREATE INDEX "scores_analysis_id_created_at_idx" ON "scores"("analysis_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "decisions_opportunity_id_created_at_idx" ON "decisions"("opportunity_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "execution_records_opportunity_id_key" ON "execution_records"("opportunity_id");

-- CreateIndex
CREATE INDEX "outbox_events_status_next_retry_at_idx" ON "outbox_events"("status", "next_retry_at");

-- CreateIndex
CREATE INDEX "outbox_events_event_type_entity_id_idx" ON "outbox_events"("event_type", "entity_id");

-- AddForeignKey
ALTER TABLE "collection_tasks" ADD CONSTRAINT "collection_tasks_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analyses" ADD CONSTRAINT "analyses_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scores" ADD CONSTRAINT "scores_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "execution_records" ADD CONSTRAINT "execution_records_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
