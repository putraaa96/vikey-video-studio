/**
 * Teks layar penutup (CTA) yang diturunkan DETERMINISTIK dari jenis CTA + data pengguna, bukan karangan LLM.
 * Narasi (naskah) sudah mengikuti CTA yang sama dari brief; modul ini menyamakan tombol dan teks kecil di layar.
 */
export type CtaKind = "save" | "follow" | "comment" | "link" | "offer";

export type CtaScreenCopy = {
  /** isi kartu nama akun; undefined = kartu tidak ditampilkan */
  handle?: string;
  button: string;
  /** teks kecil di bawah tombol; undefined = tidak ditampilkan */
  disclaimer?: string;
};

const BUTTON: Record<CtaKind, string> = {
  save: "Simpan Video Ini",
  follow: "Ikuti Akunnya",
  comment: "Tulis di Komentar",
  link: "Klik Link di Bio",
  offer: "Lihat Penawaran",
};

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : "";
};

export function ctaScreenCopy(cta: { type: CtaKind; text?: string } | null | undefined, accountName?: string | null): CtaScreenCopy {
  const type: CtaKind = cta?.type ?? "save";
  const handle = clip(accountName ?? "", 24) || undefined;
  // teks kecil = kalimat CTA dari pengguna bila cukup pendek; selain itu dikosongkan (tidak dipotong sembarang)
  const disclaimer = cta?.text ? clip(cta.text, 70) || undefined : undefined;
  return { ...(handle ? { handle } : {}), button: BUTTON[type], ...(disclaimer ? { disclaimer } : {}) };
}

/** Terapkan salinan CTA ke slot pola `cta` hasil LLM: handle/tombol/teks kecil selalu dari data, bukan dari model. */
export function applyCtaCopy<T extends { pattern: string; slots: Record<string, unknown> }>(choice: T, copy: CtaScreenCopy): T {
  if (choice.pattern !== "cta") return choice;
  const { handle: _h, disclaimer: _d, ...rest } = choice.slots as Record<string, unknown>;
  return { ...choice, slots: { ...rest, button: copy.button, ...(copy.handle ? { handle: copy.handle } : {}), ...(copy.disclaimer ? { disclaimer: copy.disclaimer } : {}) } };
}
