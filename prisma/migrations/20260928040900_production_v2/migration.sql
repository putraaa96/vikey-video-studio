-- Production v2: per-scene visual type and per-shot plan (nullable so
-- pre-v2 jobs render unchanged as legacy broll).
ALTER TABLE "scenes" ADD COLUMN "scene_type" TEXT;
ALTER TABLE "scenes" ADD COLUMN "shots_json" JSONB;
