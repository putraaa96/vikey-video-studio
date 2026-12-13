-- Canonical storyboard snapshot and human approval state for Remotion scenes.
ALTER TABLE "scenes" ADD COLUMN "storyboard_json" JSONB;
ALTER TABLE "scenes" ADD COLUMN "approval_status" TEXT NOT NULL DEFAULT 'DRAFT';
ALTER TABLE "scenes" ADD COLUMN "approved_at" TIMESTAMP(3);

CREATE INDEX "scenes_approval_status_idx" ON "scenes"("approval_status");
