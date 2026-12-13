-- Tahap F lapisan Studio: log per job + indeks.
-- ADDITIVE ONLY: hanya tabel baru; tidak ada perubahan/hapus pada tabel existing.
CREATE TABLE "job_logs" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT,
    "source" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'info',
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "job_logs_video_job_id_idx" ON "job_logs"("video_job_id");
CREATE INDEX "job_logs_created_at_idx" ON "job_logs"("created_at");

ALTER TABLE "job_logs" ADD CONSTRAINT "job_logs_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
