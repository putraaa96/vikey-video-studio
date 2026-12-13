-- Opsi maskot per job (form Buat). Additive: default true agar job lama tetap
-- memakai maskot seperti sebelumnya. false = semua scene motion tanpa maskot.
ALTER TABLE "video_jobs" ADD COLUMN "use_mascot" BOOLEAN NOT NULL DEFAULT true;
