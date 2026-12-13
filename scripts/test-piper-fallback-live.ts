/**
 * Uji NYATA jatuh-ke-Piper saat Edge TTS tidak bisa dipakai (butuh Piper + Whisper terpasang: jalankan di container).
 *   docker compose exec agent-worker npx tsx scripts/test-piper-fallback-live.ts
 * Skenario kegagalan Edge: interpreter hilang · skrip keluar 3 (audio terpotong) · jaringan mati (skrip asli,
 * DNS dipatahkan) · macet (batas waktu 45 dtk). Tiap skenario harus: menghasilkan WAV Piper utuh, ditandai
 * suara cadangan, dan tetap lolos alignment Whisper (alignmentSource = whisper).
 */
import { mkdir, mkdtemp, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const work = await mkdtemp(path.join(tmpdir(), "edge-down-"));
process.env.VOICE_PROVIDER = "edge";
process.env.WORD_ALIGNER = "whisper";
const failSh = path.join(work, "fail3.sh");
await writeFile(failSh, "#!/bin/sh\necho 'audio tetap terpotong' >&2\nexit 3\n"); await chmod(failSh, 0o755);
const hangSh = path.join(work, "hang.sh");
await writeFile(hangSh, "#!/bin/sh\nsleep 120\n"); await chmod(hangSh, 0o755);
const offlinePy = path.join(work, "offline.py");
await writeFile(offlinePy, [
  "import socket, sys, runpy",
  "def _no(*a, **k): raise OSError('simulasi: jaringan mati')",
  "socket.getaddrinfo = _no",
  "socket.create_connection = _no",
  "runpy.run_path('/opt/edge/edge_say.py', run_name='__main__')",
].join("\n"));

const { env } = await import("../core/env.js");
const { generateVoice, probeAudioDurationMs, resetEdgeBreaker } = await import("../video/voice-engine/index.js");
const { isBackupVoice, voiceProviderOfPath } = await import("../video/voice-engine/provider-of.js");
const { alignSceneWords } = await import("../video/timeline/aligner.js");

let failed = 0;
const ok = (c: boolean, n: string, x = "") => { console.log(`${c ? "ok  " : "FAIL"} ${n}${x ? " — " + x : ""}`); if (!c) failed++; };
const realPython = env.edgeTtsPython;

const scenarios: Array<{ name: string; python: string; script: string; text: string }> = [
  { name: "interpreter Edge hilang", python: path.join(work, "tidak-ada", "python"), script: "/opt/edge/edge_say.py", text: "Meta Ads memakai AI untuk menaksir siapa yang paling mungkin membeli produkmu hari ini." },
  { name: "audio terpotong (skrip keluar 3)", python: "/bin/sh", script: failSh, text: "Anggaran harian dua puluh ribu rupiah cukup untuk menguji tiga materi iklan sekaligus." },
  { name: "jaringan mati (skrip asli, DNS dipatahkan)", python: realPython, script: offlinePy, text: "Pantau ROAS setiap pagi supaya kamu tahu iklan mana yang layak ditambah anggarannya." },
  { name: "layanan macet (batas waktu 45 dtk)", python: "/bin/sh", script: hangSh, text: "Pilih tujuan kampanye yang sesuai dengan hasil yang kamu inginkan dari iklan ini." },
];

const dir = path.join(env.storageRoot, "voice");
await mkdir(dir, { recursive: true });
for (const sc of scenarios) {
  // env dibaca lewat objek `env` (mutable) oleh mesin: ubah di tempat
  (env as { edgeTtsPython: string }).edgeTtsPython = sc.python;
  (env as { edgeTtsScript: string }).edgeTtsScript = sc.script;
  resetEdgeBreaker();
  const t0 = Date.now();
  let r: Awaited<ReturnType<typeof generateVoice>> | null = null;
  let err = "";
  try { r = await generateVoice(sc.text, {}); } catch (e) { err = String(e).slice(0, 200); }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (!r) { ok(false, `${sc.name}: menghasilkan suara`, err); continue; }
  const dur = await probeAudioDurationMs(r.filePath);
  ok(r.provider === "piper" && voiceProviderOfPath(r.filePath) === "piper", `${sc.name}: jatuh ke Piper`, `${secs}s, provider=${r.provider}`);
  ok(dur !== null && dur > 2500 && dur < 15000, `${sc.name}: WAV utuh`, `${dur}ms`);
  ok(isBackupVoice(r.filePath, "edge"), `${sc.name}: ditandai suara cadangan`);
  const al = await alignSceneWords({ text: sc.text, voiceDurMs: dur, sceneDurMs: (dur ?? 0) + 300, voicePath: r.filePath });
  ok(al.alignmentSource === "whisper" && !al.fellBack, `${sc.name}: alignment Whisper pada suara cadangan`, `${al.wordTimings.length} kata, source=${al.alignmentSource}`);
}

/* pemutus sirkuit: setelah 2 kegagalan beruntun, beat berikutnya tidak menunggu Edge lagi */
{
  resetEdgeBreaker();
  (env as { edgeTtsPython: string }).edgeTtsPython = path.join(work, "tidak-ada", "python"); // gagal cepat
  for (const t of ["Satu kalimat uji pemutus sirkuit nomor satu untuk Piper.", "Satu kalimat uji pemutus sirkuit nomor dua untuk Piper."]) await generateVoice(t, {});
  (env as { edgeTtsPython: string }).edgeTtsPython = "/bin/sh"; // bila Edge dicoba lagi akan MACET 45 dtk
  (env as { edgeTtsScript: string }).edgeTtsScript = hangSh;
  const t0 = Date.now();
  const r = await generateVoice("Kalimat ketiga harus langsung ke Piper tanpa menunggu layanan Edge yang macet.", {});
  const secs = (Date.now() - t0) / 1000;
  ok(r.provider === "piper" && secs < 20, "pemutus sirkuit: beat ke-3 tidak menunggu Edge macet", `${secs.toFixed(1)}s`);
}

console.log(failed ? `\n${failed} GAGAL` : "\nsemua lulus");
process.exit(failed ? 1 : 0);
