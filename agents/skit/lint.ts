import { PUNCH_TECHNIQUES, type SkitScript } from "./schema.js";

/**
 * Checklist aturan naskah (docs/skit-studio-aturan-naskah.md §3) yang bisa
 * dicek tanpa LLM. Setiap pelanggaran = satu kalimat perbaikan yang
 * diumpankan balik ke percobaan berikutnya. Hal yang butuh penilaian
 * (lucu/tidak, rantai benar-benar nyambung) tetap tugas prompt.
 */

/** Kecepatan bicara Edge TTS id-ID (kata/detik), jeda antarbaris, beat diam. */
const WORDS_PER_SECOND = 2.7;
const LINE_GAP_S = 0.35;
const PAUSE_S = 1.2;

const MAX_WORDS = 12;
/** Teknik lelucon (docs/skit-studio-teknik-lelucon.md): hook cepat, Panda singkat, punchline singkat. */
const MAX_HOOK_WORDS = 8;
const MAX_PANDA_WORDS = 10;
const MAX_PUNCH_WORDS = 10;
const MAX_REVEAL_WORDS = 8;
const MAX_POV_WORDS = 8;
const MAX_POSTER_WORDS = 3;
const MAX_POSTER_CHARS = 18;
const META = ["wkwk", "haha", "hehe", "lucu ya", "bercanda", "becanda", "saya memang pelit"];
const EXPLAINING = ["persis seperti yang", "seperti yang bapak minta", "maksud saya", "intinya", "pelajarannya", "moral"];
const BRANDS = ["whatsapp", "tiktok", "instagram", "shopee", "tokopedia", "lazada", "gojek", "grab", "youtube", "facebook"];

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const words = (s: string) => norm(s).split(" ").filter(Boolean);

/**
 * Anggaran kata total (semua baris) untuk naskah 13 baris dengan satu jeda,
 * diturunkan dari rumus estimateSeconds. Model menghitung kata jauh lebih
 * andal daripada memperkirakan detik — tanpa ini naskah sering kepanjangan.
 */
export function wordBudget(minSeconds: number, maxSeconds: number): { minWords: number; maxWords: number } {
  const overhead = PAUSE_S + 12 * LINE_GAP_S;
  return {
    minWords: Math.ceil((minSeconds - overhead) * WORDS_PER_SECOND),
    maxWords: Math.floor((maxSeconds - overhead) * WORDS_PER_SECOND * 0.95),
  };
}

export function estimateSeconds(script: SkitScript): number {
  return script.lines.reduce((s, l) => s + (l.role === "jeda" ? PAUSE_S : words(l.text).length / WORDS_PER_SECOND + LINE_GAP_S), 0);
}

/**
 * Papan tembok: maks 3 kata / 18 huruf, huruf besar. Tidak valid → undefined
 * (papan tidak tampil) — sengaja tidak menolak naskah agar tak menambah
 * percobaan ulang untuk elemen dekoratif.
 */
export function cleanPoster(poster?: string): string | undefined {
  const t = (poster ?? "").replace(/\s+/g, " ").trim().toUpperCase();
  if (!t || t.length > MAX_POSTER_CHARS || t.split(" ").length > MAX_POSTER_WORDS) return undefined;
  return t;
}

export function lintSkit(script: SkitScript, opts: { minSeconds?: number; maxSeconds?: number; requirePov?: boolean } = {}): string[] {
  const issues: string[] = [];
  const lines = script.lines;
  const thread = norm(script.thread);

  // Struktur: hook, punchline tunggal oleh Bos, tag di akhir.
  if (lines[0]?.speaker !== "bos" || lines[0]?.role !== "hook") issues.push('Baris pertama harus hook dari Bos (role "hook").');
  const punchIdx = lines.map((l, i) => (l.role === "punchline" ? i : -1)).filter((i) => i >= 0);
  if (punchIdx.length !== 1) issues.push(`Harus tepat satu baris role "punchline" (sekarang ${punchIdx.length}).`);
  const p = punchIdx[0] ?? -1;
  if (p >= 0) {
    if (lines[p].speaker !== "bos") issues.push("Punchline harus diucapkan Bos.");
    if (p < lines.length - 3) issues.push("Punchline harus di salah satu dari tiga baris terakhir.");
    const after = lines.slice(p + 1);
    if (after.some((l) => l.role !== "tag" && l.role !== "jeda")) issues.push('Setelah punchline hanya boleh "jeda" atau "tag".');
    if (!lines.slice(0, p).some((l) => l.role === "jeda")) issues.push('Butuh satu beat "jeda" (diam) sebelum punchline untuk jeda tawa.');
    // Punchline harus eskalasi BARU, bukan pengulangan baris Bos sebelumnya.
    const punchWords = new Set(words(lines[p].text).filter((w) => w.length > 3));
    for (const [j, l] of lines.slice(0, p).entries()) {
      if (l.speaker !== "bos" || punchWords.size === 0) continue;
      const shared = words(l.text).filter((w) => punchWords.has(w)).length;
      if (shared / punchWords.size >= 0.5) {
        issues.push(`Punchline mengulang baris ${j + 1} ("${l.text}") — punchline harus eskalasi baru yang memperlihatkan kontradiksi Bos, bukan pengulangan.`);
        break;
      }
    }
  }
  if (lines[lines.length - 1]?.role !== "tag") issues.push('Baris terakhir harus "tag" (mis. Panda: "...Siap, Pak.").');

  // Cara berpikir (prompt v3): logika Bos + teknik punchline wajib diisi.
  if (!script.game?.trim()) issues.push('Field "game" (logika aneh Bos dalam satu kalimat) wajib diisi, dan setiap baris Bos harus mengikutinya.');
  if (!(PUNCH_TECHNIQUES as readonly string[]).includes(script.punchTechnique ?? "")) {
    issues.push(`Field "punchTechnique" harus salah satu: ${PUNCH_TECHNIQUES.join(", ")}.`);
  }
  if (lines[0]?.role === "hook" && words(lines[0].text).length > MAX_HOOK_WORDS) {
    issues.push(`Hook ${words(lines[0].text).length} kata; maks ${MAX_HOOK_WORDS} — penonton memutuskan scroll dalam tiga detik.`);
  }
  if (p >= 0 && words(lines[p].text).length > MAX_PUNCH_WORDS) {
    issues.push(`Punchline ${words(lines[p].text).length} kata; maks ${MAX_PUNCH_WORDS}. Potong ekor penjelasnya; kata kunci di akhir.`);
  }

  if (/\d/.test(script.thread)) issues.push(`Benang "${script.thread}" memuat digit; tulis sebagai kata (mis. "final revisi tujuh"), sama seperti di baris naskah.`);

  // Tiga eskalasi (eskalasi + punchline >= 3).
  const escalations = lines.filter((l) => l.role === "eskalasi" || l.role === "punchline").length;
  if (escalations < 3) issues.push(`Butuh tiga eskalasi (role "eskalasi" + "punchline" ≥ 3; sekarang ${escalations}).`);

  // Benang: muncul di awal (4 baris pertama) dan menjadi dasar punchline (langsung/callback —
  // tidak bisa dicek tanpa LLM; syarat "disebut lagi di tengah" dibuang 2026-10-14 karena
  // teladan Budget-artis yang disetujui pemilik pun tidak memenuhinya).
  // Satu baris "menyebut" benang bila memuat frasanya utuh ATAU separuh lebih
  // kata kuncinya (model wajar memvariasikan "pesan suara empat menit" →
  // "pesan suara", "empat menit").
  const threadKeys = words(script.thread).filter((w) => w.length >= 3);
  const mentions = (text: string) => {
    const t = norm(text);
    if (thread && t.includes(thread)) return true;
    if (threadKeys.length < 2) return false;
    const tw = new Set(t.split(" "));
    return threadKeys.filter((k) => tw.has(k)).length / threadKeys.length >= 0.5;
  };
  const hits = lines.map((l, i) => (mentions(l.text) ? i : -1)).filter((i) => i >= 0);
  if (!hits.some((i) => i < 4)) issues.push(`Benang "${script.thread}" harus disebut di salah satu dari empat baris pertama.`);

  // Prompt v5: hook sudah memuat benang (klaim + detail janggal di tiga detik pertama) dan ada teks POV.
  if (opts.requirePov) {
    if (lines[0]?.role === "hook" && !mentions(lines[0].text)) {
      issues.push(`Hook harus memuat benang "${script.thread}" — klaim besar + detail konkret yang janggal sudah di baris 1, bukan baru di baris ketiga.`);
    }
    const pov = script.pov?.trim() ?? "";
    if (!pov) issues.push('Field "pov" wajib diisi: teks layar singkat tentang siapa dan di mana (mis. "POV: jadi admin sosmed di toko kue").');
    else {
      if (words(pov).length > MAX_POV_WORDS) issues.push(`POV ${words(pov).length} kata; maks ${MAX_POV_WORDS}.`);
      const punchWords = p >= 0 ? new Set(words(lines[p].text).filter((w) => w.length > 4 && !threadKeys.includes(w))) : new Set<string>();
      if (words(pov).filter((w) => punchWords.has(w)).length >= 2) issues.push("POV membocorkan punchline; cukup siapa dan di mana, tanpa isi lelucon.");
    }
  }

  // Mesin lelucon (teknik-lelucon §1): Panda mengulang kata kunci dengan ragu → Bos mengaku hal lebih parah, pendek.
  if (!lines.some((l, i) => l.speaker === "panda" && l.role !== "tag" && i !== lines.length - 1 && /^\s*(\.\.\.|…)/.test(l.text))) {
    issues.push('Butuh minimal satu baris Panda (selain tag) yang diawali "..." — mengulang kata kunci Bos dengan ragu ("...Sehari, Pak?"), umpan untuk pengakuan yang lebih parah.');
  }
  lines.forEach((l, i) => {
    if (l.speaker === "bos" && l.role === "eskalasi" && words(l.text).length > MAX_REVEAL_WORDS) {
      issues.push(`Baris ${i + 1}: pengakuan Bos ${words(l.text).length} kata; maks ${MAX_REVEAL_WORDS}. Jawab pendek dan santai ("Sebulan.", "Bukan. Dia pernah foto bareng.").`);
    }
  });

  // Peran karakter + bahasa per baris.
  let run = 0;
  let prev = "";
  lines.forEach((l, i) => {
    const n = i + 1;
    if (l.role === "jeda") {
      if (l.text.trim()) issues.push(`Baris ${n}: "jeda" harus berteks kosong.`);
      prev = "";
      run = 0;
      return;
    }
    if (!l.text.trim()) issues.push(`Baris ${n}: teks kosong hanya untuk role "jeda".`);
    const t = norm(l.text);
    if (words(l.text).length > MAX_WORDS) issues.push(`Baris ${n} terlalu panjang (${words(l.text).length} kata; maks ${MAX_WORDS}).`);
    if (/\d/.test(l.text)) issues.push(`Baris ${n}: tulis angka sebagai kata (mis. "lima puluh ribu"), bukan digit.`);
    for (const e of EXPLAINING) if (t.includes(e)) issues.push(`Baris ${n} menjelaskan lelucon ("${e}") — hapus; biar penonton yang menyimpulkan.`);
    for (const b of BRANDS) if (t.split(" ").includes(b)) issues.push(`Baris ${n} menyebut merek "${b}" — ganti dengan istilah umum.`);
    for (const m of META) if (t.includes(m)) issues.push(`Baris ${n} memuat "${m}" — tokoh tidak pernah menertawakan/menyadari leluconnya.`);
    if (l.speaker === "panda" && words(l.text).length > MAX_PANDA_WORDS) {
      issues.push(`Baris ${n}: Panda ${words(l.text).length} kata; maks ${MAX_PANDA_WORDS}. Panda "orang waras": fakta/pertanyaan pendek.`);
    }
    if (l.speaker === "panda" && l.text.includes("!")) issues.push(`Baris ${n}: Panda tidak pernah marah/berseru — hapus "!".`);
    if (l.speaker === "panda" && (l.role === "solusi" || l.role === "punchline")) issues.push(`Baris ${n}: Panda tidak memberi solusi/punchline; perannya keberatan berbasis fakta.`);
    run = l.speaker === prev ? run + 1 : 1;
    prev = l.speaker;
    if (run > 2) issues.push(`Baris ${n}: lebih dari dua baris beruntun dari ${l.speaker}; rantai harus bergantian keberatan → solusi.`);
  });

  const secs = estimateSeconds(script);
  const min = opts.minSeconds ?? 15;
  const max = opts.maxSeconds ?? 35;
  if (secs < min || secs > max) {
    const total = lines.reduce((n, l) => n + words(l.text).length, 0);
    const b = wordBudget(min, max);
    issues.push(
      `Perkiraan durasi ${secs.toFixed(0)} dtk di luar ${min}–${max} dtk (${total} kata total; targetkan ${b.minWords}–${b.maxWords} kata). ` +
        (secs > max ? "Pendekkan kalimat yang ada (buang kata pengisi), jangan hapus baris yang menyebut benang." : "Tambah satu eskalasi, bukan topik baru."),
    );
  }

  return issues;
}
