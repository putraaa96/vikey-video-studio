/**
 * Skit Studio — suara untuk satu naskah beat dari HOST (Studio Remotion lokal).
 *
 *   npx tsx scripts/skit-voice.ts budget-keluarga
 *
 * Sama dengan tahap suara job SKIT (core/skit/voice.ts), tapi Edge TTS
 * dijalankan lewat `docker exec` di container agent-worker (venv whisper),
 * hasil ke remotion/public/skit/<id>/ dan props ke remotion/props/skit-<id>.json
 * untuk `remotion render ... Skit --props=...`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { SKIT_SFX, synthSkitSfx } from "../core/audio/skit-sfx.js";
import { encodeWavStereo } from "../core/audio/sfx-synth.js";
import { synthSkitVoice, type SkitTts } from "../core/skit/voice.js";
import type { SkitBeat } from "../remotion/src/skit/types.js";

const CONTAINER = process.env.SKIT_TTS_CONTAINER ?? "vikey-video-studio-v1-full-agent-worker-1";
const EDGE = "/opt/whisper/venv/bin/edge-tts";

/** Edge di container → /tmp container → salin ke host. */
const dockerTts: SkitTts = async (spec, text, out) => {
  const remote = `/tmp/skit-voice/${out.replace(/^.*[\\/]/, "")}`;
  execFileSync("docker", ["exec", CONTAINER, "mkdir", "-p", "/tmp/skit-voice"]);
  execFileSync("docker", ["exec", CONTAINER, EDGE, "--voice", spec.voice, `--rate=${spec.rate}`, `--pitch=${spec.pitch}`, "--text", text, "--write-media", remote]);
  execFileSync("docker", ["cp", `${CONTAINER}:${remote}`, out]);
  execFileSync("docker", ["exec", CONTAINER, "rm", "-f", remote]);
};

async function main() {
  const id = process.argv[2] ?? "budget-keluarga";
  const root = resolve(import.meta.dirname, "..");
  const mod = await import(pathToFileURL(join(root, "remotion/src/skit/scripts", `${id}.ts`)).href);
  const beats: SkitBeat[] = Object.values(mod).find(Array.isArray) as SkitBeat[];
  if (!beats) throw new Error(`skrip ${id} tidak mengekspor array beat`);

  const voice = await synthSkitVoice(beats, { dir: join(root, "remotion/public/skit", id), srcPrefix: `skit/${id}`, tts: dockerTts, onLine: console.log });

  const sfxDir = join(root, "remotion/public/skit/sfx");
  mkdirSync(sfxDir, { recursive: true });
  for (const sound of SKIT_SFX) {
    const file = join(sfxDir, `${sound}.wav`);
    if (!existsSync(file)) writeFileSync(file, encodeWavStereo(synthSkitSfx(sound)));
  }

  const propsFile = join(root, "remotion/props", `skit-${id}.json`);
  writeFileSync(propsFile, JSON.stringify({ beats, voice }, null, 2));
  const total = voice.reduce((s, c) => s + (c?.seconds ?? 0), 0);
  console.log(`props → ${propsFile} (${voice.filter(Boolean).length} klip, ${total.toFixed(1)} dtk suara)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
