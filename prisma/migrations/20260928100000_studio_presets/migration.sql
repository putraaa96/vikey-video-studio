-- Tahap E lapisan Studio: preset gaya.
-- ADDITIVE ONLY: tabel baru + kolom nullable baru (tanpa mengubah data/kolom existing).
CREATE TABLE "style_presets" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "config_json" JSONB NOT NULL,
    "is_builtin" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "style_presets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "style_presets_key_key" ON "style_presets"("key");

ALTER TABLE "video_jobs" ADD COLUMN "style_preset_key" TEXT;
ALTER TABLE "video_jobs" ADD COLUMN "style_preset_json" JSONB;

ALTER TABLE "batch_queues" ADD COLUMN "style_preset_key" TEXT;
ALTER TABLE "batch_queues" ADD COLUMN "style_preset_json" JSONB;
