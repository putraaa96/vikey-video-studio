/**
 * Penanda klaim berisiko pada naskah (Sesi 3). BUKAN pengecekan fakta: tidak ada
 * sumber untuk memverifikasi. Tugasnya menandai kalimat yang paling mungkin
 * keliru atau berbahaya bila dibiarkan tanpa tinjauan manusia: angka/statistik
 * tanpa sumber, klaim mutlak, janji hasil, harga, dan topik sensitif.
 * Deterministik (regex) dan gratis; dijalankan per beat dari VO.
 */
export type ClaimKind = "angka" | "klaim-mutlak" | "janji-hasil" | "harga" | "perbandingan" | "sensitif";
export type ClaimFlag = {
  beat: number;
  kind: ClaimKind;
  risk: "tinggi" | "sedang";
  /** potongan teks yang memicu */
  match: string;
  why: string;
  suggestion: string;
};

type Rule = { kind: ClaimKind; risk: "tinggi" | "sedang"; re: RegExp; why: string; suggestion: string };

const RULES: Rule[] = [
  { kind: "klaim-mutlak", risk: "tinggi", re: /\b(pasti|dijamin|garansi|100\s*%|tanpa (?:risiko|resiko|gagal)|tidak (?:akan )?pernah gagal|selalu berhasil|mustahil gagal)\b/gi, why: "klaim mutlak sulit dibuktikan dan bisa menyesatkan", suggestion: "lunakkan: \"biasanya\", \"cenderung\", \"dalam pengalaman kami\"" },
  { kind: "janji-hasil", risk: "tinggi", re: /\b(?:cuan|untung|laba|omzet|penghasilan|income)\b[^.!?]{0,40}\b(?:pasti|dijamin|puluhan|ratusan|jutaan|berlipat|naik \d+)/gi, why: "janji hasil finansial", suggestion: "hapus janji angka; jelaskan faktor yang memengaruhi hasil" },
  { kind: "angka", risk: "sedang", re: /\b\d+(?:[.,]\d+)?\s*(?:%|persen)(?!\w)/gi, why: "persentase/statistik tanpa sumber", suggestion: "cantumkan sumber atau ganti dengan contoh kualitatif" },
  { kind: "angka", risk: "sedang", re: /\b(?:\d+(?:[.,]\d+)?|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|puluhan|ratusan|ribuan)\s*(?:kali lipat|x lipat)\b/gi, why: "pengali hasil tanpa sumber", suggestion: "sebutkan kondisi/sumbernya atau hapus" },
  { kind: "harga", risk: "sedang", re: /(?:\bRp\.?\s*\d[\d.,]*|\b\d[\d.,]*\s*(?:ribu|juta|miliar)\s*rupiah|\bgratis\b|\btermurah\b|\bdiskon \d+)/gi, why: "harga/tarif dapat berubah atau berbeda per wilayah", suggestion: "tambahkan \"kisaran\" atau \"saat video dibuat\"" },
  { kind: "perbandingan", risk: "sedang", re: /\b(?:terbaik|nomor\s*(?:1|satu)|paling (?:murah|cepat|ampuh|efektif)|lebih (?:baik|unggul) dari (?:semua|yang lain))\b/gi, why: "perbandingan superlatif tanpa dasar", suggestion: "sebut kriteria pembanding atau gunakan bahasa relatif" },
  { kind: "sensitif", risk: "tinggi", re: /\b(?:obat|penyakit|diagnosis|sembuh|kanker|diabetes|investasi|saham|kripto|crypto|pinjol|judi|hukuman|pajak|visa)\b/gi, why: "topik sensitif (kesehatan/keuangan/hukum): perlu tinjauan ahli", suggestion: "pastikan akurat; tambahkan disclaimer bila perlu" },
];

/** Tandai klaim berisiko di satu VO beat (`beat` = nomor 1..n). Satu pemicu dilaporkan sekali. */
export function flagClaims(beat: number, vo: string): ClaimFlag[] {
  const out: ClaimFlag[] = [];
  const seen = new Set<string>();
  for (const rule of RULES) {
    for (const m of vo.matchAll(rule.re)) {
      const key = `${rule.kind}:${m[0].toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ beat, kind: rule.kind, risk: rule.risk, match: m[0], why: rule.why, suggestion: rule.suggestion });
    }
  }
  return out.sort((a, b) => (a.risk === b.risk ? 0 : a.risk === "tinggi" ? -1 : 1));
}

export function flagScript(beats: Array<{ sceneIndex: number; voiceOver: string }>): { flags: ClaimFlag[]; byRisk: { tinggi: number; sedang: number }; beatsWithFlags: number } {
  const flags = beats.flatMap((b) => flagClaims(b.sceneIndex + 1, b.voiceOver));
  return {
    flags,
    byRisk: { tinggi: flags.filter((f) => f.risk === "tinggi").length, sedang: flags.filter((f) => f.risk === "sedang").length },
    beatsWithFlags: new Set(flags.map((f) => f.beat)).size,
  };
}
