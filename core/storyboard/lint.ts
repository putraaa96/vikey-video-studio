import type { Storyboard, StyleBible, VoiceAsset } from "./schema.js";
import { loadMotionCatalog } from "../motion/preset-schema.js";
import { CAPTION_BAND, CAPTION_BAND_GAP } from "./caption-pages.js";
import { firstNumberIn, voiceMentionsNumber } from "./number-words.js";

export type Issue = { level: "error" | "warn"; path: string; message: string };

export function detectStoryboardCycles(sb: Storyboard): Issue[] {
  const edges = new Map<string, string[]>();
  for (const el of sb.elements) {
    const refs: string[] = [];
    if (el.parentId) refs.push(el.parentId);
    if ("layout" in el) {
      if (el.layout.below) refs.push(el.layout.below);
      if (el.layout.rightOf) refs.push(el.layout.rightOf);
    }
    edges.set(el.id, refs);
  }
  const issues: Issue[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string, path: string[]) => {
    if (visiting.has(id)) {
      issues.push({ level: "error", path: `elements(${id})`, message: `dependency cycle: ${[...path, id].join(" -> ")}` });
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const next of edges.get(id) ?? []) visit(next, [...path, id]);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of edges.keys()) visit(id, []);
  return issues;
}

type Rect = { x: number; y: number; width: number; height: number };
const visualRect = (r: Rect & { rotation?: number }): Rect => {
  const rad = Math.abs((r.rotation ?? 0) * Math.PI / 180);
  if (!rad) return r;
  const width = Math.abs(r.width * Math.cos(rad)) + Math.abs(r.height * Math.sin(rad));
  const height = Math.abs(r.width * Math.sin(rad)) + Math.abs(r.height * Math.cos(rad));
  return { x: r.x + (r.width - width) / 2, y: r.y + (r.height - height) / 2, width, height };
};

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** Waktu baca minimum teks di layar: 500 ms + 230 ms/kata, maksimum 2600 ms. */
export function readingHoldNeededMs(words: number): number {
  return Math.min(2600, 500 + 230 * Math.max(1, words));
}

/**
 * Pemeriksaan yang tidak bisa dilakukan schema (butuh konteks: style bible, token VO, elemen lain).
 * requireResolved=false → tahap intent; true → siap approval/LOCKED.
 */
export function lint(
  sb: Storyboard,
  bible: StyleBible,
  voice: VoiceAsset,
  opts: { requireResolved: boolean },
): Issue[] {
  const issues: Issue[] = [];
  const err = (path: string, message: string) => issues.push({ level: "error", path, message });
  const warn = (path: string, message: string) => issues.push({ level: "warn", path, message });

  const W = sb.canvas.width;
  const H = sb.canvas.height;

  /* ── konsistensi dokumen ── */
  if (sb.styleBibleId !== `${bible.id}@${bible.version}`)
    err("styleBibleId", `"${sb.styleBibleId}" ≠ "${bible.id}@${bible.version}"`);
  if (sb.voiceAssetId !== voice.voiceAssetId)
    err("voiceAssetId", `"${sb.voiceAssetId}" ≠ "${voice.voiceAssetId}"`);
  if (sb.canvas.fps !== bible.canvas.fps)
    err("canvas.fps", `fps ${sb.canvas.fps} berbeda dari style bible (${bible.canvas.fps})`);

  /* ── rentang beat dari token ── */
  const tokens = new Map(voice.tokens.map((t) => [t.tokenId, t]));
  const checkPrefix = (tokenId: string, path: string) => {
    if (!tokenId.startsWith(`${sb.voiceAssetId}:`)) err(path, `tokenId "${tokenId}" tidak memakai prefix voiceAssetId "${sb.voiceAssetId}"`);
  };
  checkPrefix(sb.beat.startTokenId, "beat.startTokenId");
  checkPrefix(sb.beat.endTokenId, "beat.endTokenId");
  const t0 = tokens.get(sb.beat.startTokenId);
  const t1 = tokens.get(sb.beat.endTokenId);
  if (!t0 || !t1) {
    err("beat", "startTokenId/endTokenId tidak ada di voice asset");
    return issues;
  }
  if (t0.index > t1.index) err("beat", "startTokenId berada setelah endTokenId");
  const beatStart = t0.startMs;
  const beatEnd = t1.endMs;
  const inBeat = (i: number) => i >= t0.index && i <= t1.index;
  const beatWords = voice.tokens
    .filter((t) => inBeat(t.index))
    .map((t) => t.text)
    .join(" ");
  if (norm(sb.beat.vo) !== norm(beatWords))
    err("beat.vo", `teks beat tidak cocok dengan token: "${beatWords}"`);

  /* ── warna ── */
  const colorOk = (c: string) => c in bible.colors;
  const checkColor = (path: string, c: string | undefined) => {
    if (c && !colorOk(c)) err(path, `warna "${c}" tidak ada di style bible`);
  };
  checkColor("background.color", sb.background.color);

  /* ── id ── */
  const byId = new Map<string, Storyboard["elements"][number]>();
  sb.elements.forEach((el, i) => {
    if (byId.has(el.id)) err(`elements[${i}]`, `id ganda: "${el.id}"`);
    byId.set(el.id, el);
  });

  /* ── aturan beat ── */
  /* ── gerak (G11): preset harus ada di katalog dan cocok dengan tipe elemennya ── */
  {
    let catalog: ReturnType<typeof loadMotionCatalog> | null = null;
    try { catalog = loadMotionCatalog(); } catch (e) { warn("motion", `katalog preset tidak terbaca: ${e instanceof Error ? e.message : String(e)}`); }
    if (catalog) {
      const byId = new Map(catalog.presets.map((p) => [p.id, p]));
      const enterSet = new Set<string>();
      let sweeps = 0;
      sb.elements.forEach((el, i) => {
        const specs: Array<{ preset: string; where: string }> = [{ preset: el.enter.preset, where: `elements[${i}].enter` }, ...el.actions.map((a, j) => ({ preset: a.preset, where: `elements[${i}].actions[${j}]` }))];
        enterSet.add(el.enter.preset);
        for (const sp of specs) {
          const entry = byId.get(sp.preset);
          if (!entry) { err(sp.where, `preset "${sp.preset}" tidak ada di katalog`); continue; }
          if (!entry.targets.includes("*") && !(entry.targets as string[]).includes(el.type))
            err(sp.where, `preset "${sp.preset}" tidak berlaku untuk elemen ${el.type}`);
          if (sp.preset === "lightSweep") sweeps++;
          if (sp.preset === "countUp" && !(el.type === "text" && /\d/.test(el.text))) err(sp.where, "countUp membutuhkan elemen text yang memuat angka");
          if (sp.preset === "underlineDraw" && !("accent" in el && el.accent.length)) warn(sp.where, "underlineDraw tanpa kata beraksen tidak berefek");
        }
      });
      if (sweeps > 1) err("motion", `lightSweep ${sweeps}× dalam satu beat (maksimum 1)`);
      if (enterSet.size > 5) warn("motion", `${enterSet.size} preset masuk berbeda dalam satu beat; disarankan ≤ 5`);
    }
  }

  const heroes = sb.elements.filter((e) => e.type === "hero").length;
  if (heroes > 3) err("elements", `HERO_GANDA: ${heroes} objek hero; maksimum 3 per beat`);
  const stickers = sb.elements.filter((e) => e.type === "sticker").length;
  if (stickers > bible.rules.maxStickersPerBeat)
    err("elements", `${stickers} stiker/stempel; maksimum ${bible.rules.maxStickersPerBeat} per beat`);
  if (sb.elements.length > bible.rules.maxElementsPerBeat)
    warn("elements", `${sb.elements.length} elemen; disarankan ≤ ${bible.rules.maxElementsPerBeat}`);

  /* ── cek per elemen ── */
  const zSeen = new Map<string, Storyboard["elements"][number][]>();
  const bandTop: number | null = sb.elements.some((e) => e.type === "caption" && e.variant === "pages") ? CAPTION_BAND.y : null;

  sb.elements.forEach((el, i) => {
    const p = `elements[${i}](${el.id})`;
    const a = el as Record<string, any>;

    // relasi
    if (el.parentId && !byId.has(el.parentId)) err(p, `parentId "${el.parentId}" tidak ada`);
    if (el.parentId === el.id) err(p, "parentId menunjuk dirinya sendiri");
    if ("layout" in el) {
      for (const k of ["below", "rightOf"] as const) {
        const ref = el.layout[k];
        if (ref && !byId.has(ref)) err(p, `layout.${k} "${ref}" tidak ada`);
        if (ref === el.id) err(p, `layout.${k} menunjuk dirinya sendiri`);
      }
    }
    if (el.type === "connector") {
      for (const k of ["from", "to"] as const)
        if (!byId.has(el[k].id)) err(p, `connector.${k} "${el[k].id}" tidak ada`);
    }

    // warna & font
    checkColor(p, a.color);
    if (a.font && !(a.font in bible.fonts)) err(p, `font "${a.font}" tidak ada di style bible`);

    // teks
    if ("accent" in a && typeof a.text === "string") {
      for (const word of a.accent as string[])
        if (!norm(a.text).includes(norm(word))) err(p, `accent "${word}" tidak ada di teks`);
    }
    if (["heading", "caption", "text"].includes(el.type) && el.role === "content") {
      const fs = a.fontSize as number;
      if (fs < bible.rules.minContentFontPx)
        err(p, `fontSize ${fs} < minimum konten ${bible.rules.minContentFontPx}px`);
    }
    if (el.type === "caption") {
      checkPrefix(el.startTokenId, `${p}.startTokenId`);
      checkPrefix(el.endTokenId, `${p}.endTokenId`);
      const start = tokens.get(el.startTokenId);
      const end = tokens.get(el.endTokenId);
      if (!start || !end) err(p, "rentang caption menunjuk token yang tidak ada");
      else if (!inBeat(start.index) || !inBeat(end.index) || start.index > end.index) err(p, "rentang caption berada di luar beat atau terbalik");
      else {
        const captionWords = voice.tokens.filter((t) => t.index >= start.index && t.index <= end.index).map((t) => t.text).join(" ");
        if (norm(captionWords) !== norm(sb.beat.vo)) err(p, "caption harus mencakup seluruh VO beat");
      }
      if (el.variant === "pages") {
        const kw = el.pages?.keywordTokenId;
        if (kw) {
          const kt = tokens.get(kw);
          if (!kt || !inBeat(kt.index)) err(p, `pages.keywordTokenId "${kw}" tidak ada di beat`);
        }
        const pages = el.resolved?.pages;
        if (opts.requireResolved && !pages?.length) err(p, "caption pages belum memiliki halaman (belum lewat resolver)");
        if (pages?.length) {
          const maxWords = el.pages?.maxWords ?? 4;
          const maxLines = el.pages?.maxLines ?? 2;
          const flat = pages.flatMap((pg) => pg.tokenIds);
          const expected = voice.tokens.filter((t) => inBeat(t.index)).map((t) => t.tokenId);
          if (flat.length !== expected.length || flat.some((id, k) => id !== expected[k]))
            err(p, "halaman caption harus mencakup semua token beat, berurutan, tanpa celah/duplikat");
          pages.forEach((pg, k) => {
            if (pg.tokenIds.length > maxWords) err(p, `halaman ${k + 1}: ${pg.tokenIds.length} kata > maxWords ${maxWords}`);
            if (pg.lines > maxLines) err(p, `halaman ${k + 1}: ${pg.lines} baris > maxLines ${maxLines}`);
          });
          if (pages.length > 1 && pages.filter((pg) => pg.tokenIds.length === 1).length > Math.ceil(pages.length / 3))
            warn(p, "banyak halaman satu kata; teks akan terasa berkedip");
        }
      }
    }

    // layar: cue fokus/callout di dalam beat; region harus sudah diresolusi
    if (el.type === "screen") {
      const cues = [...el.focus.map((f, k) => ({ at: f.at, where: `${p}.focus[${k}]`, rid: f.regionId })), ...el.callouts.map((c, k) => ({ at: c.at, where: `${p}.callouts[${k}]`, rid: c.regionId }))];
      for (const c of cues) {
        checkPrefix(c.at, c.where);
        const t = tokens.get(c.at);
        if (!t) err(c.where, `cue "${c.at}" tidak ada di voice asset`);
        else if (!inBeat(t.index)) err(c.where, `cue ${c.at} di luar rentang beat`);
        if (opts.requireResolved && !el.resolved?.screen?.regions.some((r) => r.id === c.rid)) err(c.where, `region "${c.rid}" belum diresolusi`);
      }
    }
    // elemen data: cue per butir/batang di dalam beat; angka grafik wajib diucapkan di VO
    if (el.type === "barChart" || el.type === "checklist") {
      el.items.forEach((it, k) => {
        const t = tokens.get(it.at);
        checkPrefix(it.at, `${p}.items[${k}].at`);
        if (!t) err(`${p}.items[${k}]`, `cue "${it.at}" tidak ada di voice asset`);
        else if (!inBeat(t.index)) err(`${p}.items[${k}]`, `cue ${it.at} di luar rentang beat`);
      });
    }
    if (el.type === "barChart") {
      el.items.forEach((it, k) => {
        if (!voiceMentionsNumber(sb.beat.vo, it.value))
          err(`${p}.items[${k}]`, `angka ${it.value} ("${it.label}") tidak diucapkan di VO beat; grafik tidak boleh memuat data karangan`);
      });
    }
    if (el.type === "text" && el.enter.preset === "countUp") {
      const n = firstNumberIn(el.text);
      if (n !== null && !voiceMentionsNumber(sb.beat.vo, n)) warn(p, `angka ${n} pada countUp tidak ditemukan di VO beat`);
    }

    // z-index: ambigu hanya jika zIndex sama DAN kotaknya saling menimpa
    const zKey = `${el.parentId ?? "_root"}:${el.zIndex}`;
    const mine = el.resolved as Rect | undefined;
    for (const other of zSeen.get(zKey) ?? []) {
      const o = other.resolved as Rect | undefined;
      if (mine && o && overlaps(mine, o))
        warn(p, `zIndex ${el.zIndex} sama dengan "${other.id}" dan keduanya tumpang tindih (urutan tumpuk ambigu)`);
    }
    zSeen.set(zKey, [...(zSeen.get(zKey) ?? []), el]);

    // cue token
    const motions = [
      { m: el.enter, mp: `${p}.enter` },
      ...el.actions.map((m, j) => ({ m, mp: `${p}.actions[${j}]` })),
    ];
    for (const { m, mp } of motions) {
      checkPrefix(m.at.tokenId, `${mp}.at.tokenId`);
      const t = tokens.get(m.at.tokenId);
      if (!t) {
        err(mp, `tokenId "${m.at.tokenId}" tidak ada di voice asset`);
        continue;
      }
      if (!inBeat(t.index)) {
        err(mp, `token ${m.at.tokenId} di luar rentang beat (${sb.beat.startTokenId}–${sb.beat.endTokenId})`);
        continue;
      }
      const start = t.startMs + m.at.offsetMs;
      if (start < beatStart) err(mp, `mulai ${beatStart - start}ms sebelum beat dimulai`);
      if (start + m.durationMs > beatEnd + 600)
        warn(mp, `selesai ${start + m.durationMs - beatEnd}ms setelah beat berakhir`);
    }

    // reading hold: teks konten harus tetap tampil cukup lama sejak muncul sampai beat berakhir
    // (hanya pada lint akhir agar peringatan tidak ganda: lint dijalankan sebelum dan sesudah resolver)
    if (opts.requireResolved && ["heading", "text"].includes(el.type) && el.role === "content" && typeof a.text === "string") {
      const et = tokens.get(el.enter.at.tokenId);
      if (et && inBeat(et.index)) {
        const words = a.text.trim().split(/\s+/).filter(Boolean).length;
        const need = readingHoldNeededMs(words);
        const shownAt = et.startMs + el.enter.at.offsetMs + Math.min(el.enter.durationMs, 250);
        const hold = beatEnd - shownAt;
        if (hold < need) warn(p, `teks "${String(a.text).slice(0, 28)}" hanya terbaca ${Math.max(0, Math.round(hold))}ms sebelum beat berakhir; butuh ≥ ${need}ms untuk ${words} kata`);
      }
    }

    // geometri
    const raw = el.resolved as (Rect & { rotation?: number }) | undefined;
    const r = raw ? visualRect(raw) : undefined;
    if (!r) {
      if (opts.requireResolved && el.role !== "background") err(p, "resolved belum ada (belum lewat resolver)");
      return;
    }
    // band caption pages: konten lain harus selesai di atas band
    if (bandTop !== null && el.role === "content" && !el.parentId && el.type !== "caption" && el.type !== "tag" && r.y + r.height > bandTop - CAPTION_BAND_GAP)
      err(p, `konten (bawah=${Math.round(r.y + r.height)}) menimpa band caption pages (mulai ${bandTop}, jarak ${CAPTION_BAND_GAP}px)`);
    if (r.x < 0 || r.y < 0 || r.x + r.width > W || r.y + r.height > H)
      err(p, `resolved keluar canvas ${W}×${H}`);
    if (el.role === "content") {
      const s = bible.safe;
      if (r.y < s.top) err(p, `masuk safe area atas (y=${r.y} < ${s.top})`);
      if (r.y + r.height > H - s.bottom)
        err(p, `masuk safe area bawah (bawah=${r.y + r.height} > ${H - s.bottom})`);
      if (r.x < s.left || r.x + r.width > W - s.right)
        err(p, `melewati margin samping ${s.left}px`);
    }
    if (el.parentId) {
      const par = byId.get(el.parentId)?.resolved as Rect | undefined;
      if (par) {
        const tol = 1;
        if (
          r.x < par.x - tol ||
          r.y < par.y - tol ||
          r.x + r.width > par.x + par.width + tol ||
          r.y + r.height > par.y + par.height + tol
        )
          err(p, `resolved di luar parent "${el.parentId}"`);
      }
    }
  });

  return issues;
}
