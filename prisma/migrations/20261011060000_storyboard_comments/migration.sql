CREATE TABLE "storyboard_comments" (
  "id" TEXT NOT NULL, "video_job_id" TEXT NOT NULL, "scene_id" TEXT,
  "actor_id" TEXT, "body" TEXT NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storyboard_comments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "storyboard_comments_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "storyboard_comments_scene_id_fkey" FOREIGN KEY ("scene_id") REFERENCES "scenes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "storyboard_comments_video_job_id_created_at_idx" ON "storyboard_comments"("video_job_id", "created_at");
