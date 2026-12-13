/**
 * Regresi offline (tanpa DB/LLM/jaringan).
 *   npx tsx scripts/run-offline-tests.ts           # cepat (≈ 1–2 menit)
 *   npx tsx scripts/run-offline-tests.ts --full    # + still golden + determinisme (butuh Chromium/Remotion)
 * Keluar dengan kode ≠ 0 bila ada yang gagal.
 */
import { spawnSync } from "node:child_process";

const full = process.argv.includes("--full");
const fast = [
  ["typecheck root", "npx", ["tsc", "--noEmit", "-p", "."]],
  ["typecheck remotion", "npx", ["tsc", "--noEmit", "-p", "remotion"]],
  ["pola scene + lint gerak", "npx", ["tsx", "scripts/test-patterns.ts"]],
  ["scene composer (benda + kejadian)", "npx", ["tsx", "scripts/test-scene.ts"]],
  ["lint naskah v8/v9 + juri kandidat", "npx", ["tsx", "scripts/test-script-lint.ts"]],
  ["katalog metafora visual", "npx", ["tsx", "scripts/test-metaphors.ts"]],
  ["pemulihan layout beat gagal", "npx", ["tsx", "scripts/test-layout-fallback.ts"]],
  ["storyboard 1A (resolver/lint/commit)", "npx", ["tsx", "scripts/test-storyboard-1a.ts"]],
  ["katalog preset gerak", "npx", ["tsx", "scripts/test-motion-presets.ts"]],
  ["pemetaan whisper (DP)", "npx", ["tsx", "scripts/test-whisper-map.ts"]],
  ["aligner", "npx", ["tsx", "scripts/test-aligner.ts"]],
  ["klasifikasi galat", "npx", ["tsx", "scripts/test-ops-errors.ts"]],
  ["alert + webhook", "npx", ["tsx", "scripts/test-ops-alerts.ts"]],
  ["suara edge + fallback", "npx", ["tsx", "scripts/test-edge-voice.ts"]],
  ["caption pages + SRT/VTT", "npx", ["tsx", "scripts/test-caption-pages.ts"]],
  ["variasi pola", "npx", ["tsx", "scripts/test-variety.ts"]],
  ["data + integritas angka + transisi", "npx", ["tsx", "scripts/test-data-transitions.ts"]],
  ["audio: SFX, ducking, library musik", "npx", ["tsx", "scripts/test-audio.ts"]],
  ["aset layar: library, kamera, screen-demo", "npx", ["tsx", "scripts/test-screens.ts"]],
  ["kursor+klik, keamanan SVG, reading hold", "npx", ["tsx", "scripts/test-cursor-svg.ts"]],
  ["tema tampilan (kontras, penerapan, cache)", "npx", ["tsx", "scripts/test-themes.ts"]],
  ["tempo suara + penanda suara cadangan", "npx", ["tsx", "scripts/test-tempo-backup.ts"]],
  ["edit cepat storyboard (whitelist)", "npx", ["tsx", "scripts/test-storyboard-edit.ts"]],
  ["whisper server persisten", "npx", ["tsx", "scripts/test-whisper-server.ts"]],
  ["penanda klaim berisiko", "npx", ["tsx", "scripts/test-claims.ts"]],
  ["saldo provider + validasi callout", "npx", ["tsx", "scripts/test-provider-status.ts"]],
  ["kamus ucapan + alignment bentuk ucapan", "npx", ["tsx", "scripts/test-pronunciation.ts"]],
  ["checkpoint + lanjutkan job (DB)", "npx", ["tsx", "scripts/test-resume.ts"]],
] as const;
const heavy = [
  ["golden stills (perseptual)", "npx", ["tsx", "scripts/golden-still-hashes.ts", "--check"]],
  ["determinisme render", "npx", ["tsx", "scripts/test-determinism.ts"]],
] as const;

const rows: Array<{ name: string; ok: boolean; sec: number; tail: string }> = [];
for (const [name, cmd, args] of [...fast, ...(full ? heavy : [])]) {
  const t0 = Date.now();
  const r = spawnSync(cmd, [...args], { encoding: "utf8", shell: process.platform === "win32", maxBuffer: 32 * 1024 * 1024 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n");
  rows.push({ name, ok: r.status === 0, sec: Number(((Date.now() - t0) / 1000).toFixed(1)), tail: out.slice(-3).join(" | ").slice(0, 200) });
  console.log(`${r.status === 0 ? "ok  " : "FAIL"} ${name} (${rows[rows.length - 1].sec}s)`);
  if (r.status !== 0) console.log(`     ${rows[rows.length - 1].tail}`);
}
const failed = rows.filter((r) => !r.ok);
console.log(`\n${rows.length - failed.length}/${rows.length} lulus${full ? " (mode penuh)" : ""}`);
process.exit(failed.length ? 1 : 0);
