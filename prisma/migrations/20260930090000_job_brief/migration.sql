-- Fase 1 (PROMPT-v2): brief opsional per job (CTA berbasis data).
-- Migrasi baru, additive: tidak menyentuh kolom/tabel lama. Job tanpa brief
-- (NULL) tetap jalan dengan CTA bawaan aman dari topik.
ALTER TABLE "video_jobs" ADD COLUMN "brief" JSONB;
