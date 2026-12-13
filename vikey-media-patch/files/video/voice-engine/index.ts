import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { recordCostEvent } from "../../core/cost/cost-engine.js";

const log = childLogger("voice-engine");
const execFileAsync = promisify(execFile);

export interface VoiceProfile {
  voiceId?: string;
  language?: string;
  speed?: number; // 0.5 - 2.0
}

export interface VoiceGenerationResult {
  filePath: string;
  durationMs: number;
  provider: string;
}

export interface VoiceEngine {
  generateVoice(text: string, voiceProfile: VoiceProfile): Promise<VoiceGenerationResult>;
}

// ---- ElevenLabs implementation -------------------------------------------
class ElevenLabsVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile): Promise<VoiceGenerationResult> {
    if (!env.elevenLabsApiKey) {
      throw new Error("ELEVENLABS_API_KEY not configured");
    }
    const voiceId = profile.voiceId ?? "21m00Tcm4TlvDq8ikWAM"; // default ElevenLabs voice
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": env.elevenLabsApiKey,
      },
      body: JSON.stringify({ text, model_id: "eleven_multilingual_v2" }),
    });
    if (!res.ok) throw new Error(`ElevenLabs HTTP ${res.status}`);

    const buffer = Buffer.from(await res.arrayBuffer());
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${hashText(text)}.mp3`);
    await writeFile(filePath, buffer);

    // Rough duration estimate: ElevenLabs doesn't return duration directly
    // in this basic call; ~150 words/min average speech rate.
    const words = text.split(/\s+/).length;
    const durationMs = (words / 150) * 60_000;

    return { filePath, durationMs, provider: "elevenlabs" };
  }
}

// ---- Local mock TTS (silent-but-valid placeholder audio) -----------------
class MockVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, _profile: VoiceProfile): Promise<VoiceGenerationResult> {
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${hashText(text)}.txt`); // placeholder marker file (see README)
    await writeFile(filePath, `MOCK VOICE-OVER AUDIO PLACEHOLDER\n\n${text}\n`);

    const words = text.split(/\s+/).length;
    const durationMs = Math.max(800, (words / 150) * 60_000);

    return { filePath, durationMs, provider: "mock" };
  }
}

// Local spoken audio for offline development. The Dockerfile installs espeak-ng.
class LocalVoiceEngine implements VoiceEngine {
  async generateVoice(text: string, profile: VoiceProfile): Promise<VoiceGenerationResult> {
    const outDir = path.join(env.storageRoot, "voice");
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${hashText(text)}.wav`);
    const language = profile.language || process.env.LOCAL_TTS_VOICE || "en-us";
    await execFileAsync("espeak-ng", ["-v", language, "-s", "165", "-w", filePath, text], {
      timeout: 30_000,
    });
    const words = text.trim().split(/\s+/).length;
    return { filePath, durationMs: Math.max(800, (words / 165) * 60_000), provider: "local-espeak" };
  }
}

function hashText(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return Math.abs(h).toString(16);
}

const engines: Record<string, VoiceEngine> = {
  elevenlabs: new ElevenLabsVoiceEngine(),
  mock: new MockVoiceEngine(),
  local: new LocalVoiceEngine(),
};

/**
 * Entry point used by the pipeline. Voice provider is chosen by
 * VOICE_PROVIDER env var, never hardcoded into agent/pipeline code —
 * swapping TTS vendors means changing one env var and adding a class here.
 */
export async function generateVoice(
  text: string,
  voiceProfile: VoiceProfile = {},
  videoJobId?: string,
): Promise<VoiceGenerationResult> {
  const providerName = env.voiceProvider in engines ? env.voiceProvider : "mock";
  const engine = engines[providerName];

  try {
    const result = await engine.generateVoice(text, voiceProfile);
    await recordCostEvent({
      videoJobId,
      type: "VOICE_GENERATION",
      provider: result.provider,
      budgetPool: "economy",
      unitsUsed: text.length,
      costUsd: result.provider === "mock" ? 0 : text.length * 0.00003,
      metadata: { chars: text.length },
    });
    return result;
  } catch (err) {
    // An explicitly selected voice provider must never silently produce a mute video.
    log.error({ err: String(err), providerName }, "voice provider failed");
    throw err;
  }
}
