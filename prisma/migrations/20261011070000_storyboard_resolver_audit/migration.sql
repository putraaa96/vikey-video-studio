ALTER TABLE "storyboard_versions" ADD COLUMN IF NOT EXISTS "resolver_fixes_json" JSONB;
ALTER TABLE "storyboard_versions" ADD COLUMN IF NOT EXISTS "resolver_trace_json" JSONB;
ALTER TABLE "storyboard_versions" ADD COLUMN IF NOT EXISTS "alignment_source" TEXT;
