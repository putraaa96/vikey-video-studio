import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Edge TTS gagal (python/skrip tidak ada) -> harus jatuh ke Piper tanpa melempar.
const storage = await mkdtemp(path.join(tmpdir(), "edge-voice-"));
process.env.STORAGE_ROOT = storage;
process.env.EDGE_TTS_PYTHON = path.join(storage, "tidak-ada", "python");
process.env.EDGE_TTS_SCRIPT = path.join(storage, "tidak-ada", "edge_say.py");
process.env.VOICE_PROVIDER = "edge";

const { voiceEngineRegistry, generateVoice } = await import("../video/voice-engine/index.js");
let piperCalls = 0;
voiceEngineRegistry.piper = {
  async generateVoice(text: string) {
    piperCalls++;
    return { filePath: path.join(storage, "stub.wav"), durationMs: 1234, provider: "piper-stub" };
  },
};
const r = await generateVoice("Halo dunia, ini tes cadangan suara.", {}, "job-x");
assert.equal(piperCalls, 1, "Piper harus dipanggil sebagai cadangan");
assert.equal(r.provider, "piper-stub");
assert.equal(r.durationMs, 1234);
assert.ok("edge" in voiceEngineRegistry, "mesin edge harus terdaftar");
console.log("edge voice: PASS (gagal -> fallback Piper, tidak melempar)");
process.exit(0);
