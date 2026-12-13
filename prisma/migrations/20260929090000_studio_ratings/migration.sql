-- Tahap G lapisan Studio: rating kualitas per video.
-- ADDITIVE ONLY: hanya tabel baru; tidak ada perubahan/hapus pada tabel existing.
-- Relasi ke video_jobs ON DELETE SET NULL: rating BERTAHAN (video_job_id
-- menjadi NULL) untuk statistik jangka panjang walau videonya dihapus.
CREATE TABLE "video_ratings" (
    "id" TEXT NOT NULL,
    "video_job_id" TEXT,
    "rating" INTEGER NOT NULL,
    "note" TEXT,
    "workflow_version" TEXT,
    "prompt_version" TEXT,
    "schema_version" TEXT,
    "preset_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_ratings_pkey" PRIMARY KEY ("id")
);

-- 1:1 opsional dengan video_jobs.
CREATE UNIQUE INDEX "video_ratings_video_job_id_key" ON "video_ratings"("video_job_id");

-- Rating harus 1..5 (ditegakkan di DB, bukan hanya di server).
ALTER TABLE "video_ratings" ADD CONSTRAINT "video_ratings_rating_check" CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "video_ratings" ADD CONSTRAINT "video_ratings_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
