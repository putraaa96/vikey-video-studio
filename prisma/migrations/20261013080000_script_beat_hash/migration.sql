-- Fase 3 (optimasi): hash teks beat + pola scene untuk isolasi per-beat dan
-- gate SEMANTIC_STALE. Semua kolom nullable — job legacy tetap valid.

ALTER TABLE "scenes" ADD COLUMN "script_beat_hash" TEXT;

ALTER TABLE "storyboard_versions" ADD COLUMN "script_beat_hash" TEXT;
ALTER TABLE "storyboard_versions" ADD COLUMN "pattern" TEXT;
