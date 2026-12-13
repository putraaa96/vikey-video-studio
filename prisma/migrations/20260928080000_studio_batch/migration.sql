-- Tahap C lapisan Studio: antrean batch.
-- ADDITIVE ONLY: hanya tabel baru; tidak ada perubahan/hapus pada tabel
-- existing (relasi ke video_jobs hidup di sisi batch_items).
CREATE TABLE "batch_queues" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "batch_queues_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "batch_items" (
    "id" TEXT NOT NULL,
    "batch_queue_id" TEXT NOT NULL,
    "order_index" INTEGER NOT NULL,
    "topic" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "video_job_id" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "batch_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "batch_queues_status_idx" ON "batch_queues"("status");
CREATE INDEX "batch_items_batch_queue_id_idx" ON "batch_items"("batch_queue_id");
CREATE INDEX "batch_items_video_job_id_idx" ON "batch_items"("video_job_id");

ALTER TABLE "batch_items" ADD CONSTRAINT "batch_items_batch_queue_id_fkey" FOREIGN KEY ("batch_queue_id") REFERENCES "batch_queues"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "batch_items" ADD CONSTRAINT "batch_items_video_job_id_fkey" FOREIGN KEY ("video_job_id") REFERENCES "video_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
