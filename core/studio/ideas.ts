import { z } from "zod";
import { prisma } from "../db.js";
import { childLogger } from "../logger/index.js";
import { aiGenerate } from "../router/ai-gateway.js";

/**
 * Tahap D lapisan Studio: pembuat ide topik.
 *
 * Satu panggilan LLM murah per permintaan lewat routing existing
 * (task "ideas" -> config/models.json). Fungsi ini HANYA boleh dieksekusi
 * dari agent-worker — API hanya membuat baris permintaan + enqueue.
 * `ai` injectable supaya test offline memakai LLM palsu (tanpa biaya).
 */

const log = childLogger("studio-ideas");

export const IDEA_PROMPT_VERSION = "ideas.v1";
export const IDEA_MIN_COUNT = 5;
export const IDEA_MAX_COUNT = 30;
export const IDEA_DEFAULT_COUNT = 20;
export const IDEA_MAX_TOPICS_STORED = 30;

export const IdeasOutputSchema = z.object({
  topics: z.array(z.unknown()).min(1).max(200), // item divalidasi per-elemen di bawah
});

export interface IdeaAiRequester {
  (req: { task: string; prompt: string; jsonMode: boolean }): Promise<{
    text: string;
    provider: string;
    model: string;
    tier: "economy" | "premium";
  }>;
}

export function buildIdeasPrompt(niche: string, audience: string | null, count: number): string {
  /* Marker `"topics"` dipakai juga oleh mock generator (providers/common)
     supaya mode offline mengenali bentuk keluaran ini. Audiens di baris
     sendiri agar ekstraksi `niche:` tidak menelan teks lain. */
  const aud = audience ? `\nAudiens target: ${audience}.` : "";
  return [
    `Kamu adalah generator ide konten video pendek edukatif (TikTok/Reels/Shorts, bahasa Indonesia).`,
    `Niche: ${niche}.${aud}`,
    `Buat EXACTLY ${count} ide topik video yang spesifik, menarik, dan berbeda satu sama lain.`,
    `Balas HANYA JSON valid dengan bentuk {"topics": ["..."]} berisi ${count} string.`,
    `Larangan: jangan menambahkan field lain, jangan memberi penjelasan di luar JSON, jangan mengulang topik yang mirip.`,
  ].join("\n");
}

/**
 * Parse + validasi keluaran LLM. Toleran terhadap dua bentuk:
 * {"topics": [...]} atau array polos [...]. Trim, buang kosong,
 * dedup in-request (normalisasi sederhana), batasi jumlah.
 */
export function parseIdeasOutput(text: string, limit: number): string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("keluaran LLM bukan JSON valid");
  }
  const candidate = Array.isArray(raw) ? { topics: raw } : raw;
  const parsed = IdeasOutputSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new Error(`keluaran LLM tidak sesuai skema: ${parsed.error.issues[0]?.message ?? "unknown"}`);
  }
  /* Item yang tidak valid (bukan string / terlalu pendek / terlalu panjang)
     dibuang satu per satu — LLM nyata kadang menyisipkan noise; batch
     tidak perlu gagal seluruhnya karena satu item. */
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of parsed.data.topics) {
    if (typeof item !== "string") continue;
    const clean = item.trim().replace(/\s+/g, " ");
    if (clean.length < 3 || clean.length > 300) continue;
    const key = normalizeIdeaTopic(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  if (out.length === 0) throw new Error("keluaran LLM tidak memuat topik yang valid");
  return out;
}

/* Normalisasi topik untuk dedup/deteksi duplikat (sama semantiknya dengan
   util.js di sisi UI: lowercase, hanya huruf+angka unicode, spasi rapat). */
export function normalizeIdeaTopic(t: string): string {
  return String(t ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Tandai topik yang duplikat dengan job yang sudah ada (TIDAK dibuang diam-diam). */
export function flagDuplicates(topics: string[], existingTopics: string[]): boolean[] {
  const existing = new Set(existingTopics.map(normalizeIdeaTopic).filter(Boolean));
  return topics.map((t) => existing.has(normalizeIdeaTopic(t)));
}

export interface GenerateIdeasResult {
  topics: string[];
  model: string;
}

export async function generateIdeas(
  input: { niche: string; audience?: string | null; count: number },
  ai: IdeaAiRequester = aiGenerate as IdeaAiRequester,
): Promise<GenerateIdeasResult> {
  const prompt = buildIdeasPrompt(input.niche, input.audience ?? null, input.count);
  const result = await ai({ task: "ideas", prompt, jsonMode: true });
  const topics = parseIdeasOutput(result.text, input.count);
  return { topics, model: result.model };
}

/**
 * Prosesor permintaan ide: PENDING/RUNNING -> DONE/FAILED.
 * Dipanggil agent-worker; biaya LLM dicatat ai-gateway ke cost_events
 * (tanpa videoJobId) sehingga ledger budget tetap utuh.
 */
export async function processIdeaRequest(
  requestId: string,
  ai: IdeaAiRequester = aiGenerate as IdeaAiRequester,
): Promise<void> {
  const row = await prisma.studioIdeaRequest.findUnique({ where: { id: requestId } });
  if (!row) {
    log.warn({ requestId }, "idea request not found (skipped)");
    return;
  }
  if (row.status === "DONE") return;

  await prisma.studioIdeaRequest.update({ where: { id: requestId }, data: { status: "RUNNING" } });
  try {
    const { topics, model } = await generateIdeas(
      { niche: row.niche, audience: row.audience, count: row.requestedCount },
      ai,
    );
    await prisma.studioIdeaRequest.update({
      where: { id: requestId },
      data: {
        status: "DONE",
        ideasJson: { topics, promptVersion: IDEA_PROMPT_VERSION },
        modelUsed: model,
        errorMessage: null,
      },
    });
    log.info({ requestId, count: topics.length, model }, "idea request done");
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const message =
      code === "WAITING_BUDGET"
        ? "budget harian habis — coba lagi setelah reset 00:00 UTC atau naikkan DAILY_BUDGET_*"
        : String(err);
    await prisma.studioIdeaRequest.update({
      where: { id: requestId },
      data: { status: "FAILED", errorMessage: message },
    });
    log.warn({ requestId, err: String(err) }, "idea request failed");
  }
}
