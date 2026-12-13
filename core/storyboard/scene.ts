import { z } from "zod";
import {
  PROP_KINDS, SCENE_EVENTS, PROP_KIND_INFO, SCENE_EVENT_INFO, EVENT_ACTION, TRAVELER_KINDS, PROP_FIXED_WIDTH,
  REPEATABLE_PARTS, eventAllowed, propHeight, displayNumber, TIME_WORD_RE, CHANGE_WORD_RE, type PropKind, type SceneEvent,
} from "./props.js";
import { digitNumbersIn, voiceMentionsNumber } from "./number-words.js";
import { HERO_ICONS, isHeroIconId } from "./hero-icons.js";

/**
 * Pola `scene` — Scene Composer (docs/scene-composer-plan.md).
 *
 * LLM merakit adegan dari BENDA (objects) + KEJADIAN (events) + FORMASI tertutup.
 * Setiap kejadian menempel ke kata yang diucapkan di VO. Program (di sini) yang
 * menentukan posisi, ukuran, preset gerak, dan waktu — LLM tidak pernah menulisnya.
 */

const Short = (n: number) => z.string().min(1).max(n);
const asList = (v: unknown): unknown => {
  if (typeof v === "string") { const s = v.trim(); return s ? [s] : []; }
  if (v === null || v === undefined) return [];
  return v;
};
const ObjId = z.string().regex(/^[a-z][a-z0-9]{0,11}$/, "id benda: huruf kecil/angka, maks 12 karakter");

export const SCENE_FORMATIONS = ["single", "swap", "pair", "stack", "journey", "focus"] as const;
export type SceneFormation = (typeof SCENE_FORMATIONS)[number];

export const FORMATION_INFO: Record<SceneFormation, string> = {
  single: "1 benda besar di tengah (satu benda berubah keadaan)",
  swap: "2-3 benda: benda A diganti benda B di tempat yang sama (WAJIB 1 kejadian replace); benda ke-3 opsional di bawahnya",
  pair: "2-3 benda: dua berdampingan (kita vs sebelah, sebelum vs sesudah); benda ke-3 opsional di bawah",
  stack: "2-3 benda atas-bawah berurutan",
  journey: "3-4 benda: tempat asal + tempat tujuan berdampingan, satu pelaku (buyer/cart/message) pindah lewat moveTo (WAJIB 1); benda ke-4 opsional di atas (mis. chat)",
  focus: "2-3 benda: 1 benda utama besar + 1-2 benda kecil pendamping di bawahnya",
};

export const SceneObjectSchema = z.object({
  id: ObjId,
  kind: z.enum(PROP_KINDS),
  text: Short(24).optional(),
  label: Short(20).optional(),
  tone: z.enum(["neutral", "good", "bad"]).optional(),
  /** hanya kind "icon": nama ikon tanpa prefiks dari DAFTAR IKON (mis. "megaphone") */
  icon: Short(32).optional(),
  rows: z.array(z.object({ label: Short(18), value: Short(14) }).strict()).max(4).optional(),
  messages: z.array(z.object({ side: z.enum(["in", "out"]), text: Short(48) }).strict()).max(2).optional(),
}).strict();
export type SceneObject = z.infer<typeof SceneObjectSchema>;

export const SceneEventSchema = z.object({
  /** kata/frasa yang BENAR-BENAR diucapkan di VO; kejadian terjadi saat kata itu terdengar */
  word: Short(30),
  do: z.enum(SCENE_EVENTS),
  target: ObjId,
  with: ObjId.optional(),
  value: Short(24).optional(),
}).strict();
export type SceneEventSlot = z.infer<typeof SceneEventSchema>;

export const SceneSlotsSchema = z.object({
  heading: z.object({ text: Short(40), accent: z.preprocess(asList, z.array(Short(24)).max(2).default([])) }).strict().optional(),
  formation: z.enum(SCENE_FORMATIONS),
  objects: z.array(SceneObjectSchema).min(1).max(4),
  events: z.array(SceneEventSchema).min(1).max(6),
}).strict();
export type SceneSlots = z.infer<typeof SceneSlotsSchema>;

/* ───────────── pencocokan kata VO ───────────── */

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const wordMatches = (token: string, w: string): boolean => {
  const a = norm(token), b = norm(w);
  if (!a || !b) return false;
  if (a === b) return true;
  if (/\d/.test(b) && a.includes(b)) return true; // "50" ↔ "Rp50"
  return b.length >= 5 && a.startsWith(b.slice(0, 5));
};

/** Indeks token awal frasa `phrase` di `tokens`; -1 bila tidak diucapkan. Frasa dicari utuh dulu, lalu kata pertamanya. */
export function findPhrase(tokens: string[], phrase: string): number {
  const words = phrase.split(/\s+/).filter((w) => norm(w));
  if (!words.length) return -1;
  for (let i = 0; i + words.length <= tokens.length; i++) if (words.every((w, k) => wordMatches(tokens[i + k], w))) return i;
  if (words.length > 1) for (let i = 0; i < tokens.length; i++) if (wordMatches(tokens[i], words[0])) return i;
  return -1;
}

/* ───────────── struktur formasi ───────────── */

type Roles = { origin?: SceneObject; dest?: SceneObject; traveler?: SceneObject; top?: SceneObject; a?: SceneObject; b?: SceneObject; extra?: SceneObject };

function journeyRoles(s: SceneSlots): Roles {
  const mv = s.events.find((e) => e.do === "moveTo");
  const byId = new Map(s.objects.map((o) => [o.id, o]));
  const traveler = mv ? byId.get(mv.target) : undefined;
  const dest = mv?.with ? byId.get(mv.with) : undefined;
  const rest = s.objects.filter((o) => o !== traveler && o !== dest);
  const origin = rest.find((o) => o.kind === dest?.kind) ?? (rest.length === 1 ? rest[0] : rest.find((o) => !["chat", "notification", "message"].includes(o.kind)) ?? rest[rest.length - 1]);
  const top = rest.find((o) => o !== origin);
  return { traveler, dest, origin, top };
}

function swapRoles(s: SceneSlots): Roles {
  const rp = s.events.find((e) => e.do === "replace");
  const byId = new Map(s.objects.map((o) => [o.id, o]));
  const a = rp ? byId.get(rp.target) : undefined;
  const b = rp?.with ? byId.get(rp.with) : undefined;
  return { a, b, extra: s.objects.find((o) => o !== a && o !== b) };
}

/* ───────────── integritas (deterministik, tanpa LLM) ───────────── */

const MOOD_SAD = /kecewa|sedih|kesal|marah|bete|bingung|ragu|cemas|panik/i;
const MOOD_HAPPY = /senang|puas|bahagia|lega|gembira|happy/i;

/** Alasan penolakan (untuk kritik ke LLM) atau null bila aman. */
export function sceneIntegrityIssue(s: SceneSlots, vo: string): string | null {
  const ids = s.objects.map((o) => o.id);
  if (new Set(ids).size !== ids.length) return "id benda ganda; pakai id berbeda untuk tiap benda";
  const byId = new Map(s.objects.map((o) => [o.id, o]));
  const voTokens = vo.split(/\s+/).filter(Boolean);
  for (const o of s.objects) {
    if (o.kind === "icon" && !(o.icon && isHeroIconId(`ph:${o.icon}`))) return `benda icon "${o.id}" wajib punya "icon" dari DAFTAR IKON (mis. "megaphone")`;
    if ((o.kind === "stamp" || o.kind === "label") && !o.text) return `benda ${o.kind} "${o.id}" wajib punya text`;
    if (o.kind === "stamp" && o.text!.split(/\s+/).length > 3) return `stempel "${o.id}" maks 3 kata`;
    if (o.kind === "bars" && (o.rows ?? []).length < 2) return `grafik "${o.id}" wajib 2-4 rows {label,value} dengan angka dari VO`;
    if (o.kind === "bars" && (o.rows ?? []).some((r) => displayNumber(r.value) === null)) return `setiap value grafik "${o.id}" wajib angka dari VO`;
  }

  for (const e of s.events) {
    const t = byId.get(e.target);
    if (!t) return `kejadian "${e.do}" menunjuk benda "${e.target}" yang tidak ada di objects`;
    if (!eventAllowed(e.do, t.kind)) return `kejadian "${e.do}" tidak berlaku untuk benda ${t.kind}; pilih kejadian lain atau benda lain`;
    if (findPhrase(voTokens, e.word) < 0) return `kata pemicu "${e.word}" tidak diucapkan di VO; pakai kata yang benar-benar ada di kalimat`;
    if (e.do === "replace" || e.do === "moveTo") {
      if (!e.with || !byId.has(e.with) || e.with === e.target) return `kejadian "${e.do}" wajib punya "with" = id benda lain yang ada`;
    } else if (e.with) return `"with" hanya untuk replace/moveTo (kejadian "${e.do}")`;
    if (e.do === "moveTo" && TRAVELER_KINDS.includes(byId.get(e.with!)!.kind)) return "tujuan moveTo harus tempat (mis. store), bukan pelaku";
    if (e.do === "reply" && !e.value) return "kejadian reply wajib punya value = isi balasan singkat";
    if (e.do === "stamp" && (!e.value || e.value.split(/\s+/).length > 3)) return "kejadian stamp wajib punya value maks 3 kata";
    if (e.do === "mood" && (!e.value || !(MOOD_SAD.test(e.value) || MOOD_HAPPY.test(e.value)))) return 'kejadian mood wajib punya value "senang" atau "kecewa"';
    if (e.do === "tick" && !TIME_WORD_RE.test(vo)) return "kejadian tick hanya bila VO menyebut waktu (menit/jam/hari/…)";
    if (e.do === "tick" && t.kind === "chat" && !e.value) return 'tick pada chat wajib punya value = lama menunggu dari VO (mis. "15 menit")';
    if ((e.do === "rise" || e.do === "fall") && !(CHANGE_WORD_RE.test(vo) || digitNumbersIn(vo).length >= 2 || s.events.some((x) => x.do === "replace"))) return `kejadian ${e.do} hanya bila VO menyebut perubahan nilai (naik/turun/jadi/…)`;
  }
  const count = (d: SceneEvent) => s.events.filter((e) => e.do === d).length;
  if (count("stamp") > 1) return "maksimal 1 stamp per adegan";
  if (count("shake") > 1) return "maksimal 1 shake per adegan";
  if (count("replace") > 1) return "maksimal 1 replace per adegan";
  if (count("moveTo") > 1) return "maksimal 1 moveTo per adegan";
  for (const o of s.objects) {
    const mine = s.events.filter((e) => e.target === o.id);
    if (mine.length > 5) return `benda "${o.id}" punya terlalu banyak kejadian (maks 5)`;
    for (const d of new Set(mine.map((e) => e.do))) {
      const times = mine.filter((e) => e.do === d).length;
      const part = d === "appear" || d === "replace" ? null : EVENT_ACTION[d].part;
      const max = part && REPEATABLE_PARTS.includes(part) ? 2 : 1;
      if (times > max) return `kejadian "${d}" dipakai ${times}× pada benda "${o.id}" (maks ${max})`;
    }
  }

  // angka di layar wajib diucapkan VO (dilarang mengarang)
  const shown = [
    ...s.objects.flatMap((o) => [o.text, o.label, ...(o.rows ?? []).flatMap((r) => [r.label, r.value]), ...(o.messages ?? []).map((m) => m.text)]),
    ...s.events.map((e) => e.value),
  ].filter((x): x is string => Boolean(x));
  for (const text of shown) for (const n of digitNumbersIn(text)) if (!voiceMentionsNumber(vo, n)) return `angka ${n} ("${text}") tidak diucapkan di VO; jangan mengarang angka`;

  const n = s.objects.length;
  switch (s.formation) {
    case "single": if (n !== 1) return "formasi single = tepat 1 benda"; break;
    case "swap": {
      if (n < 2 || n > 3) return "formasi swap = 2-3 benda";
      if (count("replace") !== 1) return "formasi swap wajib 1 kejadian replace (benda A diganti B)";
      break;
    }
    case "pair": case "stack": case "focus": if (n < 2 || n > 3) return `formasi ${s.formation} = 2-3 benda`; break;
    case "journey": {
      if (n < 3) return "formasi journey = tempat asal + tempat tujuan + pelaku (3-4 benda)";
      if (count("moveTo") !== 1) return "formasi journey wajib 1 kejadian moveTo (pelaku pindah ke tujuan)";
      const r = journeyRoles(s);
      if (!r.traveler || !TRAVELER_KINDS.includes(r.traveler.kind)) return `pelaku moveTo harus salah satu: ${TRAVELER_KINDS.join(", ")}`;
      if (!r.origin) return "formasi journey butuh tempat asal selain tujuan";
      break;
    }
  }
  if (count("replace") && s.formation !== "swap") return "replace hanya untuk formasi swap";
  if (count("moveTo") && s.formation !== "journey") return "moveTo hanya untuk formasi journey";
  return sceneFitIssue(s, vo);
}

/* ───────────── builder ───────────── */

export type SceneHelpers = {
  tokens: Array<{ tokenId: string; text?: string }>;
  at: (tokenId: string, offsetMs?: number) => { tokenId: string; offsetMs?: number };
  heading: (h: { text: string; accent: string[] }) => Record<string, unknown>;
  caption: (below: string) => Record<string, unknown>;
  /** true = caption berhalaman (band tetap di bawah); konten boleh sampai atas band */
  pages: boolean;
};

const CONTENT_W = 948; // 1080 - 2×66 (safe kiri/kanan)
const TOP = 250; // bible.safe.top / zona upper
const GAP = 60; // spacing.belowPx
const TILT = { fromY: 40, tiltDeg: 3 };

const ENTER: Record<PropKind, "popIn" | "maskReveal" | "tiltSettle" | "slideFromRight" | "slideFromLeft" | "stampHit"> = {
  price: "popIn", discount: "popIn", checkout: "popIn", buyer: "popIn", cart: "popIn", message: "popIn", notification: "popIn",
  fee: "slideFromRight", chat: "maskReveal", receipt: "maskReveal",
  product: "tiltSettle", store: "tiltSettle", admin: "tiltSettle", clock: "tiltSettle", timer: "tiltSettle", calendar: "tiltSettle", crowd: "tiltSettle",
  wallet: "tiltSettle", ad: "tiltSettle", trend: "maskReveal", bars: "maskReveal", phone: "tiltSettle",
  coins: "popIn", number: "popIn", icon: "popIn", label: "popIn", stamp: "stampHit", arrow: "slideFromLeft",
};
const enterOf = (preset: string, at: Record<string, unknown>) =>
  preset === "tiltSettle" ? { preset, durationMs: 450, at, params: TILT } : preset === "maskReveal" ? { preset, durationMs: 700, at } : { preset, durationMs: 450, at };

const DEFAULT_TEXT: Partial<Record<PropKind, string>> = { checkout: "Checkout", chat: "Chat", admin: "Admin", store: "Toko", phone: "Toko kamu" };

/** Nilai mood → kunci ikon. */
export const moodKey = (v: string | undefined): "sad" | "happy" => (v && MOOD_HAPPY.test(v) && !MOOD_SAD.test(v) ? "happy" : "sad");

type Draft = { obj: SceneObject; enterIdx: number; enterOffset: number; enterPreset: string; actions: Array<{ preset: string; target?: string; durationMs: number; idx: number; offsetMs: number }>; values: Record<string, string>; countFrom?: number; travelTo?: string };
const idOf = (objId: string) => `p-${objId}`;

/** Kejadian → draf per benda (waktu masuk, aksi, nilai bagian). Murni; dipakai builder dan cek muat. */
function draftScene(slots: SceneSlots, texts: string[]): { roles: Roles; drafts: Map<string, Draft> } {
  const n = texts.length;
  // waktu tiap kejadian = indeks token kata pemicu (urutan VO); tidak ketemu → posisi relatif urutan kejadian
  const evIdx = slots.events.map((e, i) => {
    const k = findPhrase(texts, e.word);
    return k >= 0 ? k : Math.min(n - 1, Math.round(((i + 1) / (slots.events.length + 1)) * (n - 1)));
  });
  const roles: Roles = slots.formation === "journey" ? journeyRoles(slots) : slots.formation === "swap" ? swapRoles(slots) : {};
  const drafts = new Map<string, Draft>();
  for (const o of slots.objects) drafts.set(o.id, { obj: o, enterIdx: 0, enterOffset: 0, enterPreset: ENTER[o.kind], actions: [], values: {} });

  // masuk: appear → kata itu; pengganti (replace.with) → kata replace; tempat journey → awal beat; lainnya → kejadian pertama
  for (const o of slots.objects) {
    const d = drafts.get(o.id)!;
    const appear = slots.events.findIndex((e) => e.do === "appear" && e.target === o.id);
    const asReplacement = slots.events.findIndex((e) => e.do === "replace" && e.with === o.id);
    const isPlace = o === roles.origin || o === roles.dest || o === roles.top;
    if (appear >= 0) d.enterIdx = evIdx[appear];
    else if (asReplacement >= 0) { d.enterIdx = evIdx[asReplacement]; d.enterOffset = 250; d.enterPreset = "popIn"; }
    else if (isPlace) d.enterIdx = 0;
    else {
      const firstRef = slots.events.map((e, i) => (e.target === o.id ? evIdx[i] : Infinity)).reduce((a, b) => Math.min(a, b), Infinity);
      d.enterIdx = Number.isFinite(firstRef) ? firstRef : 0;
    }
  }

  // kejadian → aksi elemen
  slots.events.forEach((e, i) => {
    const d = drafts.get(e.target)!;
    if (e.do === "appear") return;
    if (e.do === "replace") {
      d.actions.push({ preset: "exit", durationMs: 300, idx: evIdx[i], offsetMs: 0 });
      const b = drafts.get(e.with!)!;
      const fromText = d.obj.kind === "product" ? d.obj.label : d.obj.text;
      const fromN = displayNumber(fromText);
      if (fromN !== null) b.countFrom = fromN;
      // "harga coret": harga lama tetap tampil tercoret di atas harga baru
      if (fromText && fromN !== null && ["price", "number", "ad", "wallet"].includes(b.obj.kind)) b.values.was = fromText;
      return;
    }
    const spec = EVENT_ACTION[e.do];
    // kemunculan kedua kejadian yang boleh diulang memakai bagian `<part>2`
    const part = spec.part && REPEATABLE_PARTS.includes(spec.part) && d.actions.some((a) => a.target === spec.part) ? `${spec.part}2` : spec.part;
    d.actions.push({ preset: spec.preset, ...(part ? { target: part } : {}), durationMs: spec.durationMs, idx: evIdx[i], offsetMs: 0 });
    if (part && e.value) d.values[part] = e.value;
    if (e.do === "mood" && part) d.values[part] = moodKey(e.value);
    if (e.do === "moveTo") d.travelTo = idOf(e.with!);
  });

  // jeda: aksi pada kata yang sama dengan masuknya menunggu gerak masuk selesai; aksi pada kata yang sama saling berjarak 300 ms
  for (const d of drafts.values()) {
    d.actions.sort((a, b) => a.idx - b.idx);
    let lastIdx = -1, lastOffset = 0;
    for (const a of d.actions) {
      let off = a.idx <= d.enterIdx ? d.enterOffset + 380 : 0;
      if (a.idx === lastIdx) off = Math.max(off, lastOffset + 300);
      a.offsetMs = Math.min(2000, off);
      lastIdx = a.idx; lastOffset = a.offsetMs;
      if (a.idx < d.enterIdx) a.idx = d.enterIdx;
    }
  }
  return { roles, drafts };
}

const heightOfDraft = (drafts: Map<string, Draft>) => (o: SceneObject) => {
  const d = drafts.get(o.id)!;
  return propHeight({ kind: o.kind, label: o.label, rows: o.rows, messages: o.messages, values: d.values, actions: d.actions });
};

function contentHeight(formation: SceneFormation, objs: SceneObject[], roles: Roles, heightOf: (o: SceneObject) => number, gap = GAP): number {
  switch (formation) {
    case "single": return heightOf(objs[0]);
    case "swap": return Math.max(heightOf(roles.a!), heightOf(roles.b!)) + (roles.extra ? gap + heightOf(roles.extra) : 0);
    case "pair": return Math.max(heightOf(objs[0]), heightOf(objs[1])) + (objs[2] ? gap + heightOf(objs[2]) : 0);
    case "stack": return objs.reduce((s, o) => s + heightOf(o), 0) + gap * (objs.length - 1);
    case "journey": return (roles.top ? heightOf(roles.top) + gap : 0) + Math.max(heightOf(roles.origin!), heightOf(roles.dest!)) + gap + heightOf(roles.traveler!);
    case "focus": return heightOf(objs[0]) + (objs.length > 1 ? gap + Math.max(...objs.slice(1).map(heightOf)) : 0);
  }
}

/** Jumlah sambungan vertikal (`below`) antar-benda pada formasi — tempat jarak bisa dipersempit. */
function verticalGaps(formation: SceneFormation, objs: SceneObject[], roles: Roles): number {
  switch (formation) {
    case "single": return 0;
    case "swap": return roles.extra ? 1 : 0;
    case "pair": return objs[2] ? 1 : 0;
    case "stack": return objs.length - 1;
    case "journey": return (roles.top ? 1 : 0) + 1;
    case "focus": return objs.length > 1 ? 1 : 0;
  }
}

/** Jarak minimum antar-benda saat adegan dipadatkan (masih terbaca sebagai dua benda terpisah). */
const MIN_GAP = 24;

/** Batas bawah konten: atas band caption pages (1330 − 20) atau ruang caption bar. */
const contentLimit = (pages: boolean) => (pages ? 1310 : 1180);

/**
 * Formasi efektif + tinggi konten. `stack` 3 benda yang tidak muat dipadatkan menjadi
 * `focus` (benda 2 & 3 berdampingan) — deterministik, tanpa panggilan LLM.
 */
function fitFormation(slots: SceneSlots, roles: Roles, heightOf: (o: SceneObject) => number, pages: boolean): { formation: SceneFormation; contentH: number; gap: number } {
  let formation = slots.formation;
  let contentH = contentHeight(formation, slots.objects, roles, heightOf);
  if (formation === "stack" && slots.objects.length === 3 && TOP + contentH > contentLimit(pages)) {
    formation = "focus";
    contentH = contentHeight(formation, slots.objects, roles, heightOf);
  }
  // Nyaris muat (kelebihan kecil): persempit jarak antar-benda, bukan menolak adegan (T6: HP + jam lebih 10 px).
  let gap = GAP;
  const over = TOP + contentH - contentLimit(pages);
  const joints = verticalGaps(formation, slots.objects, roles);
  if (over > 0 && joints > 0 && GAP - Math.ceil(over / joints) >= MIN_GAP) {
    gap = GAP - Math.ceil(over / joints);
    contentH = contentHeight(formation, slots.objects, roles, heightOf, gap);
  }
  return { formation, contentH, gap };
}

/** Alasan bila adegan tidak muat di layar (untuk kritik ke LLM), atau null. */
export function sceneFitIssue(slots: SceneSlots, vo: string): string | null {
  const { roles, drafts } = draftScene(slots, vo.split(/\s+/).filter(Boolean));
  const { contentH } = fitFormation(slots, roles, heightOfDraft(drafts), true);
  const over = TOP + contentH - contentLimit(true);
  return over > 0 ? `adegan terlalu tinggi ${Math.round(over)}px untuk layar; kurangi benda (maks 3 benda tinggi seperti chat/kalender/toko) atau pakai formasi pair/focus` : null;
}

export function buildSceneElements(slots: SceneSlots, h: SceneHelpers): Array<Record<string, unknown>> {
  const n = h.tokens.length;
  const { roles, drafts } = draftScene(slots, h.tokens.map((t) => t.text ?? ""));

  /* ── tata letak per formasi ── */
  const widthOf = (o: SceneObject, pct: number) => PROP_FIXED_WIDTH[o.kind] ?? Math.round((CONTENT_W * pct) / 100);
  const heightOf = heightOfDraft(drafts);
  const taller = (x: SceneObject, y: SceneObject) => (heightOf(y) > heightOf(x) ? y : x);
  const objs = slots.objects;
  const { formation, contentH, gap } = fitFormation(slots, roles, heightOf, h.pages);
  const limit = contentLimit(h.pages);
  const headingH = slots.heading ? (slots.heading.text.length > 16 ? 225 : 130) : 0;
  const useHeading = Boolean(slots.heading) && TOP + headingH + GAP + contentH <= limit;
  // tanpa judul: adegan pendek dipusatkan di zona tengah, adegan tinggi mulai dari atas
  const rootLayout = (align: "left" | "center" | "right" = "center"): Record<string, unknown> =>
    useHeading ? { below: "title", align } : { zone: contentH <= 650 ? "middle" : "upper", align };

  const layouts = new Map<string, Record<string, unknown>>();
  const put = (o: SceneObject, layout0: Record<string, unknown>, pct = 80) => {
    const fixed = PROP_FIXED_WIDTH[o.kind];
    // adegan dipadatkan: sambungan below memakai jarak yang dipersempit
    const layout = layout0.below && gap !== GAP ? { ...layout0, gapPx: gap } : layout0;
    layouts.set(o.id, fixed ? layout : { ...layout, widthPct: pct });
  };
  let lowest: SceneObject = objs[0];
  switch (formation) {
    case "single": put(objs[0], rootLayout(), 80); break;
    case "swap": {
      const a = roles.a!, b = roles.b!;
      put(a, rootLayout(), 80); put(b, rootLayout(), 80);
      lowest = taller(a, b);
      if (roles.extra) { put(roles.extra, { below: idOf(lowest.id), align: "center" }, 60); lowest = roles.extra; }
      break;
    }
    case "pair": {
      put(objs[0], rootLayout("left"), 46); put(objs[1], { rightOf: idOf(objs[0].id), align: "right" }, 46);
      lowest = taller(objs[0], objs[1]);
      if (objs[2]) { put(objs[2], { below: idOf(lowest.id), align: "center" }, 80); lowest = objs[2]; }
      break;
    }
    case "stack": {
      objs.forEach((o, i) => put(o, i === 0 ? rootLayout() : { below: idOf(objs[i - 1].id), align: "center" }, 80));
      lowest = objs[objs.length - 1];
      break;
    }
    case "journey": {
      const { origin, dest, traveler, top } = roles as Required<Pick<Roles, "origin" | "dest" | "traveler">> & Roles;
      let first: Record<string, unknown> = rootLayout("left");
      if (top) { put(top, rootLayout(), 84); first = { below: idOf(top.id), align: "left" }; }
      put(origin, first, 44);
      put(dest, { rightOf: idOf(origin.id), align: "right" }, 44);
      const ow = widthOf(origin, 44), tw = widthOf(traveler, 44);
      // di bawah baris tempat (anchor = tempat tertinggi), x dipusatkan di bawah tempat asal (align left + insetX)
      put(traveler, { below: idOf(taller(origin, dest).id), align: "left", insetX: Math.max(0, Math.round((ow - tw) / 2)) }, 44);
      lowest = traveler;
      break;
    }
    case "focus": {
      put(objs[0], rootLayout(), 80);
      // satu pendamping → di tengah; dua pendamping → berdampingan kiri/kanan
      if (objs[1]) put(objs[1], { below: idOf(objs[0].id), align: objs[2] ? "left" : "center" }, objs[2] ? 44 : 60);
      if (objs[2]) put(objs[2], { rightOf: idOf(objs[1].id), align: "right" }, 44);
      lowest = objs[2] && heightOf(objs[2]) > heightOf(objs[1]) ? objs[2] : objs[1] ?? objs[0];
      break;
    }
  }

  const els: Array<Record<string, unknown>> = [];
  if (useHeading && slots.heading) els.push(h.heading(slots.heading));
  const tok = (i: number) => h.tokens[Math.max(0, Math.min(n - 1, i))].tokenId;
  objs.forEach((o, i) => {
    const d = drafts.get(o.id)!;
    const z = o === roles.traveler ? 30 : 20 + i;
    const text = o.text ?? DEFAULT_TEXT[o.kind];
    els.push({
      type: "prop", id: idOf(o.id), role: "content", zIndex: z, layout: layouts.get(o.id)!,
      kind: o.kind, ...(text ? { text } : {}), ...(o.label ? { label: o.label } : {}),
      ...(o.kind === "icon" && o.icon ? { icon: `ph:${o.icon}` } : {}),
      tone: o.tone ?? (o === roles.b && d.actions.some((a) => a.preset === "rise") ? "bad" : "neutral"),
      rows: o.rows ?? [], messages: o.messages ?? [], values: d.values,
      ...(d.countFrom !== undefined ? { countFrom: d.countFrom } : {}),
      ...(d.travelTo ? { travelTo: d.travelTo } : {}),
      enter: enterOf(d.enterPreset, h.at(tok(d.enterIdx), d.enterOffset)),
      actions: d.actions.map((a) => ({ preset: a.preset, ...(a.target ? { target: a.target } : {}), durationMs: a.durationMs, at: h.at(tok(a.idx), a.offsetMs) })),
    });
  });
  els.push(h.caption(idOf(lowest.id)));
  return els;
}

/* ───────────── prompt ───────────── */

/** Blok kosakata untuk prompt composition (benda, kejadian, formasi). */
export function sceneVocabularyForPrompt(): string {
  const kinds = PROP_KINDS.map((k) => `  - ${k}: ${PROP_KIND_INFO[k]}`).join("\n");
  const events = SCENE_EVENTS.map((e) => {
    const allowed = PROP_KINDS.filter((k) => eventAllowed(e, k));
    return `  - ${e}: ${SCENE_EVENT_INFO[e]} [untuk: ${allowed.length === PROP_KINDS.length ? "semua benda" : allowed.join(", ")}]`;
  }).join("\n");
  const forms = SCENE_FORMATIONS.map((f) => `  - ${f}: ${FORMATION_INFO[f]}`).join("\n");
  const icons = Object.keys(HERO_ICONS).map((k) => k.slice(3)).join(", ");
  return `BENDA (kind):\n${kinds}\nKEJADIAN (do):\n${events}\nFORMASI:\n${forms}\nDAFTAR IKON (untuk benda icon): ${icons}`;
}

/** Ringkasan isi adegan untuk juri (describeScreen). */
export function describeProp(e: Record<string, any>): string {
  const what = `${e.kind}${e.text ? ` "${e.text}"` : ""}${e.label ? ` (${e.label})` : ""}`;
  const acts = (e.actions ?? []).map((a: { preset: string; target?: string }) => a.target ?? a.preset);
  const vals = Object.entries(e.values ?? {}).map(([k, v]) => `${k}="${v}"`);
  return `benda ${what}${acts.length ? `; kejadian: ${acts.join(" → ")}` : ""}${vals.length ? ` [${vals.join(", ")}]` : ""}${e.travelTo ? `; pindah ke ${String(e.travelTo).replace(/^p-/, "")}` : ""}`;
}

export type { PropKind, SceneEvent };
