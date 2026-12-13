import { z } from "zod";
import { runAgent } from "../../core/orchestrator/run-agent.js";
import type { SkitBeat } from "../../remotion/src/skit/types.js";
import { BUDGET_DIRECTION, BUDGET_SCRIPT } from "./reference.js";
import type { SkitScript } from "./schema.js";
import { skitToBeats } from "./to-beats.js";

/**
 * Agent sutradara skit: naskah (sudah lolos lint) → arahan per baris dari
 * DAFTAR TERTUTUP (ekspresi, bidikan, gerak kamera, properti, SFX). Satu
 * panggilan model murah; aturan bidikan dicek deterministik di sini. Gagal
 * total → arahan bawaan skitToBeats, jadi render tidak pernah terblokir.
 */

export const BOS_EXPRESSIONS = ["bangga", "percayaDiri", "santai", "tersinggung", "kesal", "menyalahkan", "kaget"] as const;
export const PANDA_EXPRESSIONS = ["mengantuk", "siap", "datar", "tertidur", "melek"] as const;
/** SFX yang boleh dipilih sutradara. kaching/thud/snore/trombone-tag sudah otomatis di render. */
export const DIRECTOR_SFX = ["none", "ding", "whoosh", "click", "thud"] as const;

const ALL_EXPRESSIONS = [...BOS_EXPRESSIONS, ...PANDA_EXPRESSIONS] as const;

export const SkitShotSchema = z.object({
  /** Nomor baris naskah (mulai 1). */
  line: z.number().int(),
  expression: z.enum(ALL_EXPRESSIONS),
  camera: z.enum(["dekat", "wajah", "dua"]),
  move: z.enum(["none", "dorong", "snap"]),
  /** Ekspresi tokoh pendengar; wajib bila camera "dua", selain itu "none". */
  listener: z.enum(["none", ...ALL_EXPRESSIONS]),
  prop: z.enum(["none", "uang"]),
  sfx: z.enum(DIRECTOR_SFX),
});

export const SkitDirectionSchema = z.object({
  setting: z.enum(["kantor", "rumah"]),
  shots: z.array(SkitShotSchema).min(6).max(20),
});

export type SkitShot = z.infer<typeof SkitShotSchema>;
export type SkitDirection = z.infer<typeof SkitDirectionSchema>;

const MONEY = /\b(uang|rupiah|ribu|juta|budget|bayar\w*|gaji|thr|ongkos|harga|modal|kembalian\w*|duit|transfer|lembur\w*|bonus)\b/i;

const isBos = (e: string) => (BOS_EXPRESSIONS as readonly string[]).includes(e);
const isPanda = (e: string) => (PANDA_EXPRESSIONS as readonly string[]).includes(e);

/**
 * Aturan bidikan (gaya skit acuan "Budget" yang disetujui pemilik):
 * buka & tutup "dua", bergantian "dekat", reaksi "wajah" saat jeda,
 * satu "snap" tepat di punchline, ekspresi Bos bervariasi.
 */
export function lintDirection(script: SkitScript, dir: SkitDirection): string[] {
  const issues: string[] = [];
  const lines = script.lines;
  const shots = dir.shots;
  if (shots.length !== lines.length) {
    return [`Jumlah "shots" harus ${lines.length} (satu per baris naskah), sekarang ${shots.length}.`];
  }
  const last = lines.length - 1;
  let snaps = 0;
  let pushes = 0;
  let faces = 0;
  let twos = 0;
  let props = 0;
  let sfxCount = 0;

  shots.forEach((s, i) => {
    const l = lines[i];
    const n = i + 1;
    if (s.line !== n) issues.push(`shots[${i}].line harus ${n} (urut sesuai naskah).`);
    const own = l.speaker === "bos" ? isBos : isPanda;
    const other = l.speaker === "bos" ? isPanda : isBos;
    if (!own(s.expression)) issues.push(`Baris ${n}: ekspresi "${s.expression}" bukan milik ${l.speaker} (pilih dari daftar ${l.speaker}).`);
    if (s.camera === "dua") {
      twos++;
      if (s.listener === "none" || !other(s.listener)) issues.push(`Baris ${n}: bidikan "dua" butuh "listener" berupa ekspresi tokoh lawan bicara.`);
    } else if (s.listener !== "none") issues.push(`Baris ${n}: "listener" hanya untuk bidikan "dua"; isi "none".`);
    if (s.camera === "wajah") faces++;

    if (s.move === "snap") {
      snaps++;
      if (l.role !== "punchline") issues.push(`Baris ${n}: "snap" hanya untuk baris punchline.`);
    }
    if (s.move === "dorong") {
      pushes++;
      if (i > 0 && shots[i - 1].move === "dorong") issues.push(`Baris ${n}: "dorong" dua beat beruntun terasa lamban; selingi bidikan diam.`);
    }
    if (s.move !== "none" && s.camera !== "dekat") issues.push(`Baris ${n}: gerak "${s.move}" hanya dengan bidikan "dekat".`);

    if (l.role === "jeda") {
      if (s.camera === "dua" || s.move !== "none") issues.push(`Baris ${n} (jeda): pakai bidikan "wajah" atau "dekat" tanpa gerak — penonton melihat reaksi diam.`);
    }
    if (s.expression === "tertidur" && l.text.trim()) issues.push(`Baris ${n}: "tertidur" hanya untuk beat tanpa ucapan (mata tertutup tapi mulut bicara terlihat aneh).`);
    if (l.role === "punchline" && (s.expression === "kaget" || s.expression === "tersinggung")) {
      issues.push(`Baris ${n}: punchline diucapkan dengan yakin (Bos tidak sadar dirinya lucu) — jangan "${s.expression}".`);
    }

    if (s.prop === "uang") {
      props++;
      if (!MONEY.test(l.text) && i !== last) issues.push(`Baris ${n}: properti "uang" hanya pada baris yang menyebut uang (atau tag terakhir sebagai callback).`);
    }
    if (s.sfx !== "none") {
      sfxCount++;
      if (i === last) issues.push(`Baris ${n}: tag terakhir sudah otomatis memakai trombon; isi sfx "none".`);
      if (s.sfx === "thud" && (s.move === "snap" || s.expression === "menyalahkan")) issues.push(`Baris ${n}: "thud" sudah otomatis pada snap/menyalahkan; isi "none".`);
    }
  });

  if (shots[0] && shots[0].camera !== "dua") issues.push('Baris 1 harus bidikan "dua" (memperkenalkan kedua tokoh).');
  if (shots[last] && shots[last].camera !== "dua") issues.push(`Baris ${last + 1} (tag) harus bidikan "dua" — mundur memperlihatkan keduanya.`);
  const punch = lines.findIndex((l) => l.role === "punchline");
  if (punch >= 0 && snaps !== 1) issues.push(`Harus tepat satu "snap", di punchline (baris ${punch + 1}); sekarang ${snaps}.`);
  if (pushes > 3) issues.push(`"dorong" maksimal tiga kali (sekarang ${pushes}); simpan untuk solusi Bos yang paling absurd.`);
  if (faces > 3) issues.push(`Bidikan "wajah" maksimal tiga kali (sekarang ${faces}).`);
  if (twos > 4) issues.push(`Bidikan "dua" maksimal empat kali (sekarang ${twos}); sisanya "dekat" bergantian.`);
  if (props > 2) issues.push(`Properti "uang" maksimal dua kali (sekarang ${props}).`);
  if (sfxCount > 3) issues.push(`SFX pilihan maksimal tiga (sekarang ${sfxCount}); bunyi berlebihan menutupi lelucon.`);

  // Variasi wajah Bos: minimal tiga ekspresi, tidak sama tiga kali beruntun.
  const bosExpr = shots.filter((_, i) => lines[i].speaker === "bos").map((s) => s.expression);
  if (new Set(bosExpr).size < 3) issues.push(`Ekspresi Bos kurang variasi (${[...new Set(bosExpr)].join(", ")}); pakai minimal tiga berbeda.`);
  for (let i = 2; i < bosExpr.length; i++) {
    if (bosExpr[i] === bosExpr[i - 1] && bosExpr[i] === bosExpr[i - 2]) {
      issues.push(`Ekspresi Bos "${bosExpr[i]}" tiga kali beruntun; ganti salah satunya sesuai isi kalimat.`);
      break;
    }
  }
  return issues;
}

/** Arahan → beat render. Teks, jeda bicara "...", dan trombon tag tetap dari skitToBeats. */
export function applyDirection(script: SkitScript, dir: SkitDirection): SkitBeat[] {
  const base = skitToBeats(script);
  return base.map((b, i): SkitBeat => {
    const s = dir.shots[i];
    const beat: SkitBeat = { seconds: b.seconds, shot: b.shot, expression: s.expression };
    if (b.text) beat.text = b.text;
    if (b.speechDelay) beat.speechDelay = b.speechDelay;
    if (dir.setting !== "kantor") beat.setting = dir.setting;
    if (s.camera !== "dekat") beat.camera = s.camera;
    if (s.move !== "none") beat.move = s.move;
    if (s.camera === "dua" && s.listener !== "none") beat.listenerExpression = s.listener;
    if (s.prop === "uang") beat.prop = "uang";
    const sfx = [...(b.sfx ?? [])];
    if (s.sfx !== "none") sfx.push({ name: s.sfx, at: 0.1 });
    if (sfx.length) beat.sfx = sfx;
    return beat;
  });
}

export const SKIT_DIRECTOR_PROMPT_VERSION = "v1";
export const SKIT_DIRECTOR_MAX_OUTPUT_TOKENS = 4096;

const fmtLines = (script: SkitScript) =>
  script.lines.map((l, i) => `${i + 1}. [${l.speaker}/${l.role}] ${l.text || "(diam)"}`).join("\n");

/** Variabel template skit_director.vN.txt (juga dipakai CLI uji). */
export function directorPromptVars(script: SkitScript, example: { script: SkitScript; direction: SkitDirection }): Record<string, unknown> {
  return {
    thread: script.thread,
    punchlineLink: script.punchlineLink,
    lines: fmtLines(script),
    lineCount: script.lines.length,
    exampleLines: fmtLines(example.script),
    exampleDirection: JSON.stringify(example.direction),
  };
}

export function assertDirection(script: SkitScript, dir: SkitDirection): void {
  const issues = lintDirection(script, dir);
  if (issues.length) throw new Error(`Arahan melanggar aturan bidikan:\n- ${issues.join("\n- ")}`);
}

export interface SkitDirectorResult {
  beats: SkitBeat[];
  direction: SkitDirection | null;
  /** Terisi bila model gagal semua percobaan; beat memakai arahan bawaan. */
  fallbackReason?: string;
}

export async function runSkitDirectorAgent(input: { videoJobId: string; script: SkitScript }): Promise<SkitDirectorResult> {
  try {
    const { output } = await runAgent<SkitDirection>({
      videoJobId: input.videoJobId,
      agentName: "skit_director",
      promptVersion: SKIT_DIRECTOR_PROMPT_VERSION,
      input: directorPromptVars(input.script, { script: BUDGET_SCRIPT, direction: BUDGET_DIRECTION }),
      schema: SkitDirectionSchema,
      validate: (d) => assertDirection(input.script, d),
      maxOutputTokens: SKIT_DIRECTOR_MAX_OUTPUT_TOKENS,
    });
    return { beats: applyDirection(input.script, output), direction: output };
  } catch (err) {
    return { beats: skitToBeats(input.script), direction: null, fallbackReason: String(err) };
  }
}
