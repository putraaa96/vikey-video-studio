/**
 * Angka ↔ ucapan Bahasa Indonesia, untuk aturan integritas data:
 * angka yang tampil di layar (grafik/hitung naik) HARUS diucapkan di VO beat itu.
 * VO biasanya menyebut "lima puluh persen" sementara layar menulis "50%",
 * sehingga pencocokan harfiah akan selalu gagal tanpa normalisasi ini.
 */
const ONES = ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];

/** Bilangan bulat 0..999.999.999 → kata. */
export function integerToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) return "";
  if (n < 12) return ONES[n];
  if (n < 20) return `${ONES[n - 10]} belas`;
  if (n < 100) return `${ONES[Math.floor(n / 10)]} puluh${n % 10 ? " " + ONES[n % 10] : ""}`;
  if (n < 200) return `seratus${n % 100 ? " " + integerToWords(n % 100) : ""}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} ratus${n % 100 ? " " + integerToWords(n % 100) : ""}`;
  if (n < 2000) return `seribu${n % 1000 ? " " + integerToWords(n % 1000) : ""}`;
  if (n < 1_000_000) return `${integerToWords(Math.floor(n / 1000))} ribu${n % 1000 ? " " + integerToWords(n % 1000) : ""}`;
  return `${integerToWords(Math.floor(n / 1_000_000))} juta${n % 1_000_000 ? " " + integerToWords(n % 1_000_000) : ""}`;
}

/** Bentuk ucapan yang sah untuk satu nilai (bulat atau desimal). */
export function spokenForms(value: number): string[] {
  const forms = new Set<string>();
  if (Number.isInteger(value)) {
    const w = integerToWords(value);
    if (w) forms.add(w);
    // "dua ratus lima puluh ribu" ↔ ucapan tanpa "se-" bukan bentuk baku; cukup bentuk baku
    // 100 → "seratus" | "satu ratus", 1000 → "seribu" | "satu ribu"
    if (value === 100) forms.add("satu ratus");
    if (value === 1000) forms.add("satu ribu");
    if (value >= 1000 && value < 2000) forms.add(`satu ribu${value % 1000 ? " " + integerToWords(value % 1000) : ""}`);
  } else {
    const [i, f] = String(value).split(".");
    const head = integerToWords(Number(i));
    const tail = (f ?? "").split("").map((d) => ONES[Number(d)]).join(" ");
    if (head && tail) forms.add(`${head} koma ${tail}`);
  }
  return [...forms];
}

/** Semua angka yang tertulis dengan digit di teks (1.000 → 1000, 3,5 → 3.5). */
export function digitNumbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
    let s = m[0];
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    else s = s.replace(",", ".");
    const v = Number(s);
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

const normalizeWords = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()} `;

/** Apakah VO menyebut nilai ini (sebagai digit atau sebagai kata)? */
export function voiceMentionsNumber(vo: string, value: number): boolean {
  if (digitNumbersIn(vo).some((v) => Math.abs(v - value) < 1e-9)) return true;
  const text = normalizeWords(vo);
  return spokenForms(value).some((f) => text.includes(` ${f} `));
}

/** Angka pertama di sebuah string tampilan (mis. "939 token" → 939); null bila tidak ada. */
export function firstNumberIn(text: string): number | null {
  const all = digitNumbersIn(text);
  return all.length ? all[0] : null;
}
