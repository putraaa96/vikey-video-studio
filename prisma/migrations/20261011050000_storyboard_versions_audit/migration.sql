CREATE TABLE "storyboard_versions" (
  "id" TEXT NOT NULL, "video_job_id" TEXT NOT NULL, "scene_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL, "intent_json" JSONB NOT NULL, "storyboard_json" JSONB NOT NULL,
  "intent_hash" TEXT NOT NULL, "storyboard_hash" TEXT NOT NULL, "token_manifest_hash" TEXT,
  "resolver_version" TEXT, "gate_status" TEXT NOT NULL DEFAULT 'NEEDS_REVISION',
  "gate_reason" TEXT, "review_status" TEXT NOT NULL DEFAULT 'UNREVIEWED',
  "voice_asset_hash" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storyboard_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storyboard_versions_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "storyboard_versions_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "storyboard_versions_scene_id_version_key" ON "storyboard_versions"("scene_id", "version");
CREATE INDEX "storyboard_versions_video_job_id_idx" ON "storyboard_versions"("video_job_id");
CREATE TABLE "storyboard_events" (
  "id" TEXT NOT NULL, "video_job_id" TEXT NOT NULL, "scene_id" TEXT, "storyboard_version_id" TEXT,
  "actor_id" TEXT, "request_id" TEXT NOT NULL, "base_version" INTEGER, "action" TEXT NOT NULL,
  "field_changes" JSONB, "old_intent_hash" TEXT, "new_intent_hash" TEXT, "old_storyboard_hash" TEXT,
  "new_storyboard_hash" TEXT, "result" TEXT NOT NULL, "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storyboard_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storyboard_events_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "storyboard_events_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "storyboard_events_storyboard_version_id_fkey" FOREIGN KEY ("storyboard_version_id") REFERENCES "storyboard_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "storyboard_events_video_job_id_request_id_key" ON "storyboard_events"("video_job_id", "request_id");
CREATE INDEX "storyboard_events_scene_id_created_at_idx" ON "storyboard_events"("scene_id", "created_at");
CREATE TABLE "video_lock_snapshots" (
  "id" TEXT NOT NULL, "video_job_id" TEXT NOT NULL, "snapshot_hash" TEXT NOT NULL,
  "storyboard_hash" TEXT NOT NULL, "voice_asset_hash" TEXT, "asset_manifest_hash" TEXT,
  "font_manifest_hash" TEXT, "style_bible_id" TEXT, "fps" INTEGER NOT NULL,
  "snapshot_json" JSONB NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "video_lock_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "video_lock_snapshots_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "video_lock_snapshots_video_job_id_idx" ON "video_lock_snapshots"("video_job_id");
