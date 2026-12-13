-- CreateEnum
CREATE TYPE "JobState" AS ENUM ('CREATED', 'PLANNING', 'GENERATING', 'VALIDATING_JSON', 'ASSET_PROCESSING', 'VOICE_PROCESSING', 'RENDERING', 'QUALITY_REVIEW', 'SCENE_REPAIR', 'CONTINUITY_CHECK', 'READY_TO_RENDER', 'HUMAN_REVIEW_REQUIRED', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentTaskStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'RETRYING');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('APPROVED', 'NEEDS_REPAIR');

-- CreateEnum
CREATE TYPE "CostEventType" AS ENUM ('LLM_GENERATION', 'QA_REVIEW', 'ASSET_SEARCH', 'ASSET_QA', 'CONTINUITY_CHECK', 'VOICE_GENERATION', 'RENDER', 'STORAGE', 'BANDWIDTH', 'FALLBACK_COST');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_jobs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "title" TEXT NOT NULL,
    "audience" TEXT,
    "topic" TEXT NOT NULL,
    "duration_target" TEXT,
    "state" "JobState" NOT NULL DEFAULT 'CREATED',
    "workflow_version" TEXT NOT NULL DEFAULT 'v1',
    "budget_pool" TEXT NOT NULL DEFAULT 'economy',
    "final_video_path" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tasks" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT NOT NULL,
    "agent_name" TEXT NOT NULL,
    "task_hash" TEXT NOT NULL,
    "status" "AgentTaskStatus" NOT NULL DEFAULT 'PENDING',
    "attempt_number" INTEGER NOT NULL DEFAULT 1,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "model_used" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_outputs" (
    "id" TEXT NOT NULL,
    "agent_task_id" TEXT NOT NULL,
    "task_hash" TEXT NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "workflow_version" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "model_version" TEXT NOT NULL,
    "schema_version" TEXT NOT NULL,
    "output_json" JSONB NOT NULL,
    "is_valid" BOOLEAN NOT NULL DEFAULT true,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_outputs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scenes" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT NOT NULL,
    "scene_index" INTEGER NOT NULL,
    "start_second" DOUBLE PRECISION NOT NULL,
    "end_second" DOUBLE PRECISION NOT NULL,
    "visual_direction" TEXT NOT NULL,
    "voice_over" TEXT NOT NULL,
    "text_overlay" TEXT,
    "asset_query" TEXT NOT NULL,
    "asset_id" TEXT,
    "voice_asset_path" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scenes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scene_repair_attempts" (
    "id" TEXT NOT NULL,
    "scene_id" TEXT NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "previous_json" JSONB NOT NULL,
    "new_json" JSONB,
    "success" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scene_repair_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "local_path" TEXT,
    "type" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "duration_ms" INTEGER,
    "qa_score" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT NOT NULL,
    "hook_strength" DOUBLE PRECISION NOT NULL,
    "pacing" DOUBLE PRECISION NOT NULL,
    "visual_sync" DOUBLE PRECISION NOT NULL,
    "factual_accuracy" DOUBLE PRECISION NOT NULL,
    "overall_score" DOUBLE PRECISION NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "scene_reviews" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "human_reviews" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT NOT NULL,
    "reviewer_id" TEXT,
    "approved" BOOLEAN,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "human_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "human_review_sampling" (
    "id" TEXT NOT NULL,
    "workflow_name" TEXT NOT NULL,
    "sampling_rate" DOUBLE PRECISION NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "human_review_sampling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_events" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT,
    "user_id" TEXT,
    "type" "CostEventType" NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "budget_pool" TEXT NOT NULL,
    "units_used" DOUBLE PRECISION NOT NULL,
    "cost_usd" DOUBLE PRECISION NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cost_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_usage_daily" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "date" DATE NOT NULL,
    "budget_pool" TEXT NOT NULL,
    "limit_usd" DOUBLE PRECISION NOT NULL,
    "spent_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OK',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budget_usage_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_models" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model_name" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "capabilities" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_pricing_history" (
    "id" TEXT NOT NULL,
    "ai_model_id" TEXT NOT NULL,
    "input_price_per_mtok" DOUBLE PRECISION NOT NULL,
    "output_price_per_mtok" DOUBLE PRECISION NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMP(3),

    CONSTRAINT "model_pricing_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_versions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prompt_versions" (
    "id" TEXT NOT NULL,
    "agent_name" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "schema_version" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prompt_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_execution_plan" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT NOT NULL,
    "plan_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_execution_plan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "video_jobs_state_idx" ON "video_jobs"("state");

-- CreateIndex
CREATE INDEX "agent_tasks_video_job_id_idx" ON "agent_tasks"("video_job_id");

-- CreateIndex
CREATE INDEX "agent_tasks_task_hash_idx" ON "agent_tasks"("task_hash");

-- CreateIndex
CREATE UNIQUE INDEX "agent_outputs_task_hash_attempt_number_key" ON "agent_outputs"("task_hash", "attempt_number");

-- CreateIndex
CREATE INDEX "scenes_video_job_id_idx" ON "scenes"("video_job_id");

-- CreateIndex
CREATE INDEX "scene_repair_attempts_scene_id_idx" ON "scene_repair_attempts"("scene_id");

-- CreateIndex
CREATE INDEX "reviews_video_job_id_idx" ON "reviews"("video_job_id");

-- CreateIndex
CREATE INDEX "human_reviews_video_job_id_idx" ON "human_reviews"("video_job_id");

-- CreateIndex
CREATE INDEX "cost_events_video_job_id_idx" ON "cost_events"("video_job_id");

-- CreateIndex
CREATE INDEX "cost_events_type_idx" ON "cost_events"("type");

-- CreateIndex
CREATE UNIQUE INDEX "budget_usage_daily_user_id_date_budget_pool_key" ON "budget_usage_daily"("user_id", "date", "budget_pool");

-- CreateIndex
CREATE UNIQUE INDEX "ai_models_provider_model_name_key" ON "ai_models"("provider", "model_name");

-- CreateIndex
CREATE INDEX "model_pricing_history_ai_model_id_idx" ON "model_pricing_history"("ai_model_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_versions_name_version_key" ON "workflow_versions"("name", "version");

-- CreateIndex
CREATE UNIQUE INDEX "prompt_versions_agent_name_version_key" ON "prompt_versions"("agent_name", "version");

-- CreateIndex
CREATE INDEX "task_execution_plan_video_job_id_idx" ON "task_execution_plan"("video_job_id");

-- AddForeignKey
ALTER TABLE "video_jobs" ADD CONSTRAINT "video_jobs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_outputs" ADD CONSTRAINT "agent_outputs_agent_task_id_fkey" FOREIGN KEY ("agent_task_id") REFERENCES "agent_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scenes" ADD CONSTRAINT "scenes_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scene_repair_attempts" ADD CONSTRAINT "scene_repair_attempts_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "human_reviews" ADD CONSTRAINT "human_reviews_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_events" ADD CONSTRAINT "cost_events_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_events" ADD CONSTRAINT "cost_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_usage_daily" ADD CONSTRAINT "budget_usage_daily_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_pricing_history" ADD CONSTRAINT "model_pricing_history_ai_model_id_fkey" FOREIGN KEY ("ai_model_id") REFERENCES "ai_models"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_execution_plan" ADD CONSTRAINT "task_execution_plan_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
