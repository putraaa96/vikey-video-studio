/**
 * Caption gaya "pages" (TikTok/Reels): VO dipecah menjadi halaman 2–5 kata.
 *
 * Murni & deterministik: fungsi dari token VO (+ pengukur teks opsional).
 * Dipanggil resolver saat lock; hasilnya masuk `resolved.pages` sehingga ikut
 * storyboardHash. LLM tidak pernah menulis teks caption.
 */

export type CaptionToken = { tokenId: string; text: string; startMs: number; endMs: number };
export type CaptionPage = { text: string; tokenIds: string[]; startMs: number; endMs: number; lines: number };

export type PageOptions = {
  maxWords: number;
  maxLines: number;
  /** pengukur lebar nyata (fontkit); kosong = hanya batas jumlah kata */
  measure?: (text: string) => { lines: number };
};

/** Band tetap caption pages (di dalam zona "lower", di atas safe-area bawah 1540). */
export const CAPTION_BAND = { y: 1330, height: 190 } as const;
/** Jarak minimum konten ke band caption. */
export const CAPTION_BAND_GAP = 20;
export const PAGE_FONT_SIZE = 64;
export const PAGE_PADDING_X = 28;

const HARD_BREAK = /[.!?…]+["')\]]*$/;
const SOFT_BREAK = /[,;:]+["')\]]*$/;

export function buildCaptionPages(tokens: CaptionToken[], opts: PageOptions): CaptionPage[] {
  if (!tokens.length) return [];
  const linesOf = (group: CaptionToken[]) => (opts.measure ? opts.measure(group.map((t) => t.text).join(" ")).lines : 1);
  const fits = (group: CaptionToken[]) => group.length <= opts.maxWords && linesOf(group) <= opts.maxLines;

  // 1. Pemecahan serakah: batas kata/lebar, jeda keras di akhir kalimat, jeda lunak di koma.
  const groups: CaptionToken[][] = [];
  let cur: CaptionToken[] = [];
  for (const t of tokens) {
    if (cur.length && !fits([...cur, t])) { groups.push(cur); cur = []; }
    cur.push(t);
    if (HARD_BREAK.test(t.text) || (SOFT_BREAK.test(t.text) && cur.length >= 2)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);

  // 2. Halaman satu kata digabung ke tetangga bila muat (hindari kedipan).
  for (let i = 0; i < groups.length; ) {
    const g = groups[i];
    if (g.length !== 1 || groups.length === 1) { i++; continue; }
    const endsClause = HARD_BREAK.test(g[0].text) || SOFT_BREAK.test(g[0].text);
    const order = endsClause ? ["prev", "next"] : ["next", "prev"];
    let merged = false;
    for (const side of order) {
      if (side === "prev" && i > 0 && fits([...groups[i - 1], ...g])) { groups[i - 1] = [...groups[i - 1], ...g]; groups.splice(i, 1); merged = true; break; }
      if (side === "next" && i < groups.length - 1 && fits([...g, ...groups[i + 1]])) { groups[i + 1] = [...g, ...groups[i + 1]]; groups.splice(i, 1); merged = true; break; }
    }
    if (!merged) i++;
  }

  return groups.map((g) => ({
    text: g.map((t) => t.text).join(" "),
    tokenIds: g.map((t) => t.tokenId),
    startMs: g[0].startMs,
    endMs: g[g.length - 1].endMs,
    lines: linesOf(g),
  }));
}

/** Jendela tampil tiap halaman: dari kata pertamanya sampai kata pertama halaman berikut. */
export function pageWindows(pages: CaptionPage[], sceneEndMs: number): Array<{ fromMs: number; toMs: number }> {
  return pages.map((p, i) => ({ fromMs: p.startMs, toMs: i < pages.length - 1 ? pages[i + 1].startMs : Math.max(sceneEndMs, p.endMs) }));
}

const pad = (n: number, w = 2) => String(Math.max(0, Math.floor(n))).padStart(w, "0");
const stamp = (ms: number, sep: string) => {
  const t = Math.max(0, Math.round(ms));
  return `${pad(t / 3_600_000)}:${pad((t % 3_600_000) / 60_000)}:${pad((t % 60_000) / 1000)}${sep}${pad(t % 1000, 3)}`;
};

export type SceneCaptions = { offsetMs: number; endMs: number; pages: CaptionPage[] };

function cues(scenes: SceneCaptions[]): Array<{ from: number; to: number; text: string }> {
  const out: Array<{ from: number; to: number; text: string }> = [];
  for (const s of scenes) {
    const w = pageWindows(s.pages, s.endMs);
    s.pages.forEach((p, i) => out.push({ from: s.offsetMs + w[i].fromMs, to: s.offsetMs + Math.min(w[i].toMs, p.endMs + 250), text: p.text }));
  }
  return out;
}

export function pagesToSrt(scenes: SceneCaptions[]): string {
  return cues(scenes).map((c, i) => `${i + 1}\n${stamp(c.from, ",")} --> ${stamp(c.to, ",")}\n${c.text}\n`).join("\n");
}

export function pagesToVtt(scenes: SceneCaptions[]): string {
  return `WEBVTT\n\n${cues(scenes).map((c) => `${stamp(c.from, ".")} --> ${stamp(c.to, ".")}\n${c.text}\n`).join("\n")}`;
}
