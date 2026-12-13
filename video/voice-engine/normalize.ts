import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRONUNCIATION_PATH = path.resolve(__dirname, "../../config/pronunciation.json");

let pronunciationMap: Map<string, string> | null = null;

function loadPronunciation(): Map<string, string> {
  if (pronunciationMap) return pronunciationMap;
  const map = new Map<string, string>();
  try {
    const raw = JSON.parse(readFileSync(PRONUNCIATION_PATH, "utf-8")) as Record<string, string>;
    for (const [k, v] of Object.entries(raw)) {
      if (!k.startsWith("_") && typeof v === "string" && v.trim()) map.set(k.toLowerCase(), v.trim());
    }
  } catch {
    // Missing/unreadable config: normalization still handles numbers.
  }
  pronunciationMap = map;
  return map;
}

const ONES = ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
const TEENS_PREFIX = ["dua belas", "tiga belas", "empat belas", "lima belas", "enam belas", "tujuh belas", "delapan belas", "sembilan belas"];
const TENS = ["", "", "dua puluh", "tiga puluh", "empat puluh", "lima puluh", "enam puluh", "tujuh puluh", "delapan puluh", "sembilan puluh"];

/** 0..999 -> Indonesian words (enough for video narration). */
export function smallNumberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  const i = Math.floor(n);
  if (i <= 11) return ONES[i];
  if (i <= 19) return TEENS_PREFIX[i - 12];
  if (i < 100) {
    const t = Math.floor(i / 10);
    const r = i % 10;
    return r === 0 ? TENS[t] : `${TENS[t]} ${ONES[r]}`;
  }
  const h = Math.floor(i / 100);
  const rest = i % 100;
  const head = h === 1 ? "seratus" : `${ONES[h]} ratus`;
  return rest === 0 ? head : `${head} ${smallNumberToWords(rest)}`;
}

function integerToWords(nStr: string): string {
  const n = Number(nStr.replace(/\./g, "").replace(/,/g, ""));
  if (!Number.isFinite(n) || n > 999_999_999) return nStr;
  if (n >= 1_000_000) {
    const millions = Math.floor(n / 1_000_000);
    const rest = n % 1_000_000;
    const head = millions === 1 ? "satu juta" : `${smallNumberToWords(millions)} juta`;
    return rest === 0 ? head : `${head} ${integerToWords(String(rest))}`;
  }
  if (n < 1000) return smallNumberToWords(n);
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const head = thousands === 1 ? "seribu" : `${smallNumberToWords(thousands)} ribu`;
  return rest === 0 ? head : `${head} ${smallNumberToWords(rest)}`;
}

function decimalToWords(intPart: string, fracPart: string): string {
  const fracWords = fracPart
    .split("")
    .map((d) => ONES[Number(d)] ?? d)
    .join(" ");
  return `${integerToWords(intPart)} koma ${fracWords}`;
}

/**
 * Expands numbers/multipliers/currency into spoken Indonesian words:
 *   "8%" -> "delapan persen", "Rp50.000" -> "lima puluh ribu rupiah",
 *   "2x" -> "dua kali", "5-6" -> "lima sampai enam", "3,5" -> "tiga koma lima".
 */
export function numberToSpeech(text: string): string {
  let out = text;

  // Currency first: Rp50.000 / Rp 50.000 / Rp50,000
  // Satuan (ribu/juta/…) ikut ditangkap supaya "rupiah" diucapkan SESUDAH satuan:
  // "Rp50 ribu" -> "lima puluh ribu rupiah" (bukan "lima puluh rupiah ribu"),
  // "Rp1,5 juta" -> "satu koma lima juta rupiah", "Rp. 50.000" -> "lima puluh ribu rupiah".
  out = out.replace(/(?<![\p{L}\p{N}])rp\.?\s?(\d(?:[\d.,]*\d)?)(?:\s?(ribu|rb|juta|jt|miliar|milyar|triliun)(?![\p{L}\p{N}]))?/giu, (_m, num: string, unit?: string) => {
    const unitWord = unit ? ({ rb: "ribu", jt: "juta", milyar: "miliar" } as Record<string, string>)[unit.toLowerCase()] ?? unit.toLowerCase() : "";
    const { int, frac } = splitDecimal(num);
    const amount = frac ? `${integerToWords(int)} koma ${frac.split("").map((d) => ONES[Number(d)] ?? d).join(" ")}` : integerToWords(int);
    return `${amount}${unitWord ? ` ${unitWord}` : ""} rupiah`;
  });

  // Ranges: 5-6 / 5-6% / 200-300 (no currency letters involved)
  out = out.replace(/(\d[\d.,]*)\s?[-–]\s?(\d[\d.,]*)(%?)/g, (_m, a: string, b: string, pct: string) =>
    `${numberToWords(bare(a))} sampai ${numberToWords(bare(b))}${pct ? " persen" : ""}`,
  );

  // Percent: 8% / 12.5%
  out = out.replace(/(\d+(?:[.,]\d+)?)\s?%/g, (_m, num: string) => {
    const { int, frac } = splitDecimal(num);
    return frac
      ? `${integerToWords(int)} koma ${frac.split("").map((d) => ONES[Number(d)] ?? d).join(" ")} persen`
      : `${integerToWords(int)} persen`;
  });

  // Multipliers: 3x / 3x lipat
  out = out.replace(/(\d+(?:[.,]\d+)?)\s?x(?=\s|$|\b)/gi, (_m, num: string) => {
    const { int, frac } = splitDecimal(num);
    const base = frac
      ? `${integerToWords(int)} koma ${frac.split("").map((d) => ONES[Number(d)] ?? d).join(" ")} kali`
      : `${integerToWords(int)} kali`;
    return base;
  });

  // Plain decimals and integers (word boundary, not followed by x/%)
  out = out.replace(/(?<![\w.,])\d+(?:[.,]\d+)?(?![\w.%x])/gi, (m) => {
    const { int, frac } = splitDecimal(m);
    return frac
      ? `${integerToWords(int)} koma ${frac.split("").map((d) => ONES[Number(d)] ?? d).join(" ")}`
      : integerToWords(m);
  });

  return out;
}

function bare(s: string): string {
  return s.replace(/[.,]/g, "");
}

function splitDecimal(num: string): { int: string; frac: string | null } {
  const clean = num.trim();
  // Indonesian thousands grouping: 1.000 / 50.000.000 (dot groups of 3).
  if (/^\d{1,3}(\.\d{3})+$/.test(clean)) return { int: clean.replace(/\./g, ""), frac: null };
  const m = clean.match(/^(\d+)(?:[.,](\d+))?$/);
  if (!m) return { int: num, frac: null };
  return { int: m[1], frac: m[2] ?? null };
}

function numberToWords(num: string): string {
  const { int, frac } = splitDecimal(num);
  if (frac) {
    return `${integerToWords(int)} koma ${frac.split("").map((d) => ONES[Number(d)] ?? d).join(" ")}`;
  }
  return integerToWords(int);
}

/**
 * TTS-only normalization: numbers -> spoken Indonesian words, known
 * abbreviations -> spelled-out forms (config/pronunciation.json).
 * Subtitles keep the ORIGINAL text; only the Piper input changes.
 */
export function normalizeForSpeech(text: string): string {
  let out = numberToSpeech(text ?? "");

  const map = loadPronunciation();
  if (map.size > 0) {
    // Word-boundary replace, longest keys first so overlapping codes resolve.
    const keys = [...map.keys()].sort((a, b) => b.length - a.length).map(escapeRe);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${keys.join("|")})(?![\\p{L}\\p{N}])`, "giu");
    out = out.replace(re, (m) => map.get(m.toLowerCase()) ?? m);
  }

  return out.replace(/\s+/g, " ").trim();
}

/**
 * Sidik jari kamus untuk TEKS ini: hanya entri yang benar-benar muncul di teks.
 * Kosong bila tidak ada → cache suara scene tanpa istilah terkait tidak berubah saat
 * kamus diperluas; scene yang memuat istilah dengan ejaan baru disintesis ulang.
 */
export function pronunciationFingerprintFor(text: string): string {
  const map = loadPronunciation();
  if (map.size === 0) return "";
  const words = new Set((text ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const hits = [...map.entries()].filter(([k]) => k.split(/\s+/).every((w) => words.has(w))).sort(([a], [b]) => a.localeCompare(b));
  return hits.length ? hits.map(([k, v]) => `${k}=${v}`).join(";") : "";
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
