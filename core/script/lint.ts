/**
 * Fase 2 — lint script deterministik (tanpa LLM).
 *
 * Prinsip:
 *  - ERROR = layak retry LLM sekali dengan feedback (kalimat terlalu panjang,
 *    beat kembar, beat kosong). Dijalankan di dalam loop runAgent.
 *  - WARNING = catatan kualitas (pola klise) — dicatat, TIDAK memicu retry,
 *    supaya penghematan Fase 1 tidak dibalikkan oleh retry yang tidak perlu.
 */

import { CHANGE_WORD_RE, TIME_WORD_RE } from "../storyboard/props.js";

export interface ScriptLike {
  hook: string;
  narration: string[];
  cta: string;
}

export interface ScriptLint {
  errors: string[];
  warnings: string[];
}

/** Hook maksimal ~3 detik: kecepatan suara ≈2,4 kata/detik -> 8 kata. */
export const HOOK_MAX_WORDS = 8;

const wordCount = (s: string) => (s.trim().match(/\S+/g) ?? []).length;

const STOPWORDS = new Set([
  "yang", "dan", "atau", "untuk", "dengan", "pada", "dari", "itu", "ini", "apa",
  "bagaimana", "adalah", "para", "ke", "di", "the", "a", "an", "of", "to", "in",
  "banyak", "orang", "soal", "bih", "kamu", "kalian", "kita", "mereka", "nih",
  "kan", "loh", "dong", "aja", "saja", "cuma", "hanya", "juga", "akan", "sudah",
]);

/** Token bermakna (mirip agents/script salientTokens; disalin ringan agar core tidak bergantung ke agents). */
export function salientTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Pola klise — WARNING saja. */
const CLICHE = [
  { re: /^tahukah kamu\b/i, label: "pembuka generik 'tahukah kamu'" },
  { re: /\bcontohnya\b/i, label: "frasa 'contohnya' (pakai contoh konkret langsung)" },
  { re: /^makanya\b/i, label: "frasa 'makanya ...' sebagai pembuka kalimat" },
  { re: /^ini solusinya\b/i, label: "frasa 'ini solusinya'" },
  { re: /^stop (melakukan|melakukan)\b/i, label: "pola 'stop melakukan X'" },
  { re: /\b(tiga|3) pilar\b/i, label: "framework generik 'tiga pilar'" },
  { re: /\bbukan (berarti|cuma|sekadar|hanya)\b/i, label: "pola 'bukan berarti/cuma X' (kontras klise)" },
  { re: /\btanpa ribet\b/i, label: "frasa generik 'tanpa ribet'" },
  { re: /\bkunci(nya)? (utama|sukses)\b/i, label: "frasa generik 'kunci utama/sukses'" },
  { re: /^simpan video ini biar nggak lupa\b/i, label: "CTA templat 'simpan video ini biar nggak lupa'" },
  { re: /\b(sangat|penting) (penting|banget)\b/i, label: "pendapat generik 'sangat penting/penting banget' (tunjukkan kejadiannya)" },
  { re: /\bdi era digital\b/i, label: "frasa generik 'di era digital'" },
];

/**
 * Kalimat naskah teladan di script.v9.txt. Mode ketat menolak naskah yang
 * menyalin 5+ kata berurutan dari sini (model murah cenderung menyalin contoh).
 * Harus sama dengan isi prompt — dicek oleh scripts/test-script-lint.ts.
 */
export const SCRIPT_V9_EXAMPLE_LINES = [
  "Chat jam delapan, dibalas besok, pembeli hilang.",
  "Pembeli tanya stok jam 8 malam, admin baru sempat bales besok siang.",
  "Pas dibalas, dia sudah checkout di toko sebelah yang jawab lima menit.",
  "Malam ini pasang balasan otomatis: stok ada, admin balas jam 7 pagi.",
  "Simpan, lalu pasang balasan otomatisnya sebelum tokomu tutup malam ini.",
  "Keranjang penuh, tapi nggak pernah dibayar?",
  "Harga di foto Rp50 ribu, pas checkout totalnya tiba-tiba jadi Rp90 ribu.",
  "Pembeli kaget di layar terakhir, lalu keranjangnya ditinggal begitu saja.",
  "Tulis perkiraan total di foto pertama, biar angkanya nggak bikin kaget.",
  "Simpan, terus cek foto pertama produk terlarismu hari ini juga.",
];

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
const grams = (s: string, n: number) => {
  const w = words(s);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
};
const EXAMPLE_GRAMS = new Set(SCRIPT_V9_EXAMPLE_LINES.flatMap((l) => [...grams(l, 5)]));

/** Beat yang memperagakan PERUBAHAN (pemicu pola `scene`): dua angka, kata waktu, atau kata perubahan. */
export function showsChange(text: string): boolean {
  const nums = text.match(/\d+([.,]\d+)?/g) ?? [];
  return nums.length >= 2 || TIME_WORD_RE.test(text) || CHANGE_WORD_RE.test(text);
}

const NUMBER_WORDS = /\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|belas|puluh|ratus|ribu|juta|rupiah|hari|jam|menit|minggu|bulan)\b/i;
const hasConcreteNumber = (text: string) => /\d/.test(text) || NUMBER_WORDS.test(text);

/** Jumlah kata kerja saran berbeda dalam satu beat (>=3 = menumpuk saran). */
function adviceCount(text: string): number {
  const verbs = text.match(/\b(pakai|pasang|kirim|tambah(kan)?|buat|bikin|tahan|benerin|perbaiki|aktifkan|catat|atur|ganti|simpan)\b/gi) ?? [];
  return new Set(verbs.map((v) => v.toLowerCase())).size;
}

/** Lint satu script. errors = layak rewrite; warnings = catatan saja. */
const WORD_NUM: Record<string, number> = { dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10 };
const LIST_NOUN = "(kesalahan|cara|tips|tip|langkah|alasan|rahasia|trik|hal|kebiasaan|mitos|fakta|ide|strategi|penyebab)";

/** Jumlah item yang dijanjikan judul/topik ("3 kesalahan", "lima cara"), atau null. */
export function promisedCount(topic?: string): number | null {
  if (!topic) return null;
  const m = topic.toLowerCase().match(new RegExp("\\b(\\d{1,2}|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\\s+" + LIST_NOUN + "\\b"));
  if (!m) return null;
  const n = /^\d/.test(m[1]) ? parseInt(m[1], 10) : WORD_NUM[m[1]];
  return n >= 2 && n <= 10 ? n : null;
}

const ORDINALS = /\b(pertama|kedua|ketiga|satu|dua|tiga|1|2|3)\b/i;

export type BeatRole = "hook" | "narration" | "cta";
const ROLE_MAX_WORDS: Record<BeatRole, number> = { hook: HOOK_MAX_WORDS, narration: 20, cta: 24 };

/**
 * Cek SATU beat hasil repair dengan aturan yang sama seperti naskah v9: batas kata
 * per peran, klise, templat CTA, dan salinan teladan. Kosong = lolos.
 */
export function beatIssues(role: BeatRole, text: string): string[] {
  const issues: string[] = [];
  const t = (text ?? "").trim();
  const n = wordCount(t);
  if (n > ROLE_MAX_WORDS[role]) issues.push(`${role}: ${n} kata (maks ${ROLE_MAX_WORDS[role]}) — persingkat`);
  for (const { re, label } of CLICHE) if (re.test(t)) issues.push(`${role}: ${label}`);
  if (role === "cta" && /^simpan video ini\b/i.test(t)) issues.push('cta: jangan dibuka dengan templat "Simpan video ini" — mulai dari langkah terakhirnya (mis. "Simpan, lalu ...")');
  const copied = [...grams(t, 5)].find((g) => EXAMPLE_GRAMS.has(g));
  if (copied) issues.push(`${role}: menyalin contoh di prompt ("${copied}")`);
  return issues;
}

/**
 * `strict` (script v9): catatan kualitas yang dulu hanya warning menjadi ERROR
 * (satu kali rewrite) — tanpa angka, klise di hook/narasi, saran menumpuk — plus
 * cek baru: tidak ada beat perubahan, pembuka narasi seragam, menyalin teladan.
 * Tanpa `strict` perilakunya sama persis dengan v8.
 */
export function lintScript(script: ScriptLike, opts: { topic?: string; strict?: boolean } = {}): ScriptLint {
  const errors: string[] = [];
  const warnings: string[] = [];

  const beats: Array<[string, string, number]> = [
    ["hook", script.hook, HOOK_MAX_WORDS],
    ...script.narration.map((n, i) => [`narration[${i}]`, n, 20] as [string, string, number]),
    ["cta", script.cta, 24],
  ];
  for (const [label, text, max] of beats) {
    if (!text || text.trim().length < 3) {
      errors.push(`${label}: beat kosong`);
      continue;
    }
    const n = wordCount(text);
    if (n > max) errors.push(`${label}: ${n} kata (maks ${max}) — persingkat agar muat durasi pendek`);
  }

  // Beat kembar (mirin tapi bukan salinan persis) — salinan persis sudah
  // ditangkap assertTopicBoundScript; di sini kemiripan makna >= 0.9.
  const toks = script.narration.map((n) => salientTokens(n));
  for (let i = 0; i < toks.length; i++) {
    for (let j = i + 1; j < toks.length; j++) {
      if (jaccard(toks[i], toks[j]) >= 0.9) {
        errors.push(`narration[${i}] dan narration[${j}] kembar secara makna (overlap ${Math.round(jaccard(toks[i], toks[j]) * 100)}%) — ganti salah satunya dengan poin BARU`);
      }
    }
  }

  // CTA yang menyalin topik/judul = templat malas (error: layak satu rewrite).
  if (opts.topic) {
    const t = salientTokens(opts.topic);
    const c = salientTokens(script.cta);
    if (t.size >= 3 && c.size) {
      let hit = 0;
      for (const x of t) if (c.has(x)) hit++;
      if (hit / t.size >= 0.7) errors.push("cta menyalin judul/topik — tulis ulang: sebut langkah terakhir dan alasan konkret untuk bertindak");
    }
  }

  // Janji jumlah di judul harus ditepati. Hanya 3 narasi: "3 X" -> tiap narasi = satu item
  // (ditandai urutan, error); jumlah lain tak muat -> warning agar judul tidak ingkar.
  const promised = promisedCount(opts.topic);
  if (promised === 3) {
    const marked = script.narration.filter((n) => ORDINALS.test(n.split(/[,:]/)[0])).length;
    if (marked < 3) errors.push("judul menjanjikan 3 item: tiap narasi harus membahas SATU item dan diberi penanda urutan (mis. 'Pertama:', 'Kedua:', 'Ketiga:')");
  } else if (promised !== null) {
    warnings.push(`judul menjanjikan ${promised} item tetapi hanya ada 3 narasi — janji tak tertepati`);
  }

  // Satu beat = satu saran. >=3 kata kerja saran berbeda = menumpuk.
  const quality = opts.strict ? errors : warnings;
  script.narration.forEach((n, i) => {
    if (adviceCount(n) >= 3) quality.push(`narration[${i}]: menumpuk beberapa saran dalam satu beat${opts.strict ? " — sisakan SATU saran" : ""}`);
  });
  if (!hasConcreteNumber([script.hook, ...script.narration].join(" "))) quality.push("tanpa angka/satuan konkret (rupiah, hari, jumlah) — terasa tak terukur");

  // Klise: hook paling merusak; narration/cta ikut dicatat sebagai warning.
  // Mode ketat: klise di hook/narasi = error; di cta hanya templat "simpan video ini..." yang error.
  const allBeats = [["hook", script.hook] as const, ...script.narration.map((n, i) => [`narration[${i}]`, n] as const), ["cta", script.cta] as const];
  for (const [label, text] of allBeats) {
    for (const { re, label: why } of CLICHE) {
      if (!re.test(text.trim())) continue;
      const hard = opts.strict && (label !== "cta" || /^simpan video ini/i.test(text.trim()));
      (hard ? errors : warnings).push(`${label}: ${why}`);
    }
  }

  if (opts.strict) {
    if (!script.narration.some(showsChange)) {
      errors.push("tidak ada narasi yang memperagakan PERUBAHAN — minimal satu narasi wajib memuat angka berubah (Rp50 ribu jadi Rp90 ribu), waktu berlalu (nunggu 15 menit), atau sesuatu habis/pindah/batal");
    }
    if (promised === null) {
      const openers = script.narration.map((n) => words(n).slice(0, 2).join(" "));
      for (let i = 0; i < openers.length; i++) {
        for (let j = i + 1; j < openers.length; j++) {
          if (openers[i] && openers[i] === openers[j]) errors.push(`narration[${i}] dan narration[${j}] dibuka dengan pola sama ("${openers[i]}") — variasikan`);
        }
      }
    }
    for (const [label, text] of allBeats) {
      const copied = [...grams(text, 5)].find((g) => EXAMPLE_GRAMS.has(g));
      if (copied) errors.push(`${label}: menyalin contoh di prompt ("${copied}") — tulis kalimat sendiri untuk topik ini`);
    }
  }

  return { errors, warnings };
}
