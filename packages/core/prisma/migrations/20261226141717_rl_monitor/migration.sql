-- CreateEnum
CREATE TYPE "RlChannel" AS ENUM ('projects', 'notices');

-- CreateEnum
CREATE TYPE "RlCheckStatus" AS ENUM ('ok', 'login_required', 'identity_unknown', 'blocked', 'partial', 'layout_changed', 'network_error');

-- CreateEnum
CREATE TYPE "RlCoverage" AS ENUM ('complete', 'partial', 'none');

-- CreateEnum
CREATE TYPE "RlEventKind" AS ENUM ('discovered', 'now_open', 'reopened', 'reappeared', 'not_seen', 'still_not_seen', 'deadline_moved_up', 'state_changed');

-- CreateEnum
CREATE TYPE "RlReminderStatus" AS ENUM ('pending', 'sent', 'dismissed');

-- CreateTable
CREATE TABLE "rl_accounts" (
    "id" UUID NOT NULL,
    "site" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "schedule_enabled" BOOLEAN NOT NULL DEFAULT false,
    "headed" BOOLEAN NOT NULL DEFAULT false,
    "cdp_endpoint" TEXT,
    "identity_digest" TEXT,
    "identity_bound_at" TIMESTAMPTZ(3),
    "auth_outcome_at" TIMESTAMPTZ(3),
    "paused_reason" TEXT,
    "backoff_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rl_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rl_channel_states" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "channel" "RlChannel" NOT NULL,
    "scope" TEXT NOT NULL,
    "last_run_id" TEXT,
    "last_attempt_at" TIMESTAMPTZ(3),
    "last_status" "RlCheckStatus",
    "last_coverage" "RlCoverage",
    "last_detail" TEXT,
    "last_success_at" TIMESTAMPTZ(3),

    CONSTRAINT "rl_channel_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rl_checks" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "runId" TEXT NOT NULL,
    "channel" "RlChannel" NOT NULL,
    "scope" TEXT NOT NULL,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "RlCheckStatus" NOT NULL,
    "coverage" "RlCoverage" NOT NULL,
    "pages" INTEGER NOT NULL,
    "item_count" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rl_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rl_items" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "channel" "RlChannel" NOT NULL,
    "scope" TEXT NOT NULL,
    "item_key" TEXT NOT NULL,
    "key_kind" TEXT NOT NULL,
    "suspected_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "state" TEXT,
    "raw_state" TEXT,
    "summary" TEXT,
    "published_at" TIMESTAMPTZ(3),
    "unread" BOOLEAN,
    "deadline" TIMESTAMPTZ(3),
    "direction" TEXT,
    "requirement" TEXT,
    "quota" TEXT,
    "reward" TEXT,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "miss_streak" INTEGER NOT NULL DEFAULT 0,
    "change_seq" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rl_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rl_events" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "channel" "RlChannel" NOT NULL,
    "scope" TEXT NOT NULL,
    "item_key" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" "RlEventKind" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "item" JSONB NOT NULL,

    CONSTRAINT "rl_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rl_reminders" (
    "id" UUID NOT NULL,
    "event_id" UUID,
    "account_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" "RlReminderStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "rl_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rl_accounts_site_account_key" ON "rl_accounts"("site", "account");

-- CreateIndex
CREATE UNIQUE INDEX "rl_channel_states_account_id_channel_scope_key" ON "rl_channel_states"("account_id", "channel", "scope");

-- CreateIndex
CREATE INDEX "rl_checks_created_at_idx" ON "rl_checks"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rl_checks_account_id_runId_channel_scope_key" ON "rl_checks"("account_id", "runId", "channel", "scope");

-- CreateIndex
CREATE INDEX "rl_items_account_id_channel_scope_miss_streak_idx" ON "rl_items"("account_id", "channel", "scope", "miss_streak");

-- CreateIndex
CREATE UNIQUE INDEX "rl_items_account_id_channel_scope_item_key_key" ON "rl_items"("account_id", "channel", "scope", "item_key");

-- CreateIndex
CREATE INDEX "rl_events_at_idx" ON "rl_events"("at");

-- CreateIndex
CREATE UNIQUE INDEX "rl_events_item_id_seq_key" ON "rl_events"("item_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "rl_reminders_event_id_key" ON "rl_reminders"("event_id");

-- CreateIndex
CREATE INDEX "rl_reminders_status_created_at_idx" ON "rl_reminders"("status", "created_at");

-- AddForeignKey
ALTER TABLE "rl_channel_states" ADD CONSTRAINT "rl_channel_states_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rl_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_checks" ADD CONSTRAINT "rl_checks_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rl_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_items" ADD CONSTRAINT "rl_items_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rl_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_events" ADD CONSTRAINT "rl_events_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "rl_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_events" ADD CONSTRAINT "rl_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rl_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_reminders" ADD CONSTRAINT "rl_reminders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "rl_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rl_reminders" ADD CONSTRAINT "rl_reminders_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "rl_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

