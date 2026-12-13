-- Skit Studio: tipe job + data skit. Additive: job lama = "STANDARD" (pipeline
-- video lama, perilaku tidak berubah); "SKIT" dijalankan core/skit/workflow.ts.
ALTER TABLE "video_jobs" ADD COLUMN "job_type" TEXT NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "video_jobs" ADD COLUMN "skit" JSONB;
