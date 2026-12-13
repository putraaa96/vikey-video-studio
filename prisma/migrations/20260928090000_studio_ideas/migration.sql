-- Tahap D lapisan Studio: pembuat ide topik.
-- ADDITIVE ONLY: hanya tabel baru; tidak ada perubahan/hapus pada tabel existing.
CREATE TABLE "idea_requests" (
    "id" TEXT NOT NULL,
    "niche" TEXT NOT NULL,
    "audience" TEXT,
    "requested_count" INTEGER NOT NULL DEFAULT 20,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "ideas_json" JSONB,
    "model_used" TEXT,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idea_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idea_requests_status_idx" ON "idea_requests"("status");
