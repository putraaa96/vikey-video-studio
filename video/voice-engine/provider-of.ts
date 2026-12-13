import path from "node:path";

/**
 * Penyedia yang MENGHASILKAN berkas suara, diturunkan dari nama berkasnya
 * (edge-*.wav, piper-*.wav, g-*.wav ...). Dipakai untuk menandai beat yang memakai suara cadangan
 * tanpa kolom DB baru: jalur jatuh-ke-Piper menamai berkas `piper-*`.
 */
export function voiceProviderOfPath(file: string | null | undefined): "edge" | "piper" | "google" | "elevenlabs" | "other" | null {
  if (!file) return null;
  const b = path.basename(file).toLowerCase();
  if (b.startsWith("edge-")) return "edge";
  if (b.startsWith("piper-")) return "piper";
  if (b.startsWith("g-")) return "google";
  return b.endsWith(".mp3") || b.endsWith(".wav") ? (/^[0-9a-f]+\.wav$/.test(b) ? "elevenlabs" : "other") : "other";
}

/** True bila penyedia yang dikonfigurasi adalah Edge tetapi berkas suara beat ini berasal dari cadangan. */
export function isBackupVoice(file: string | null | undefined, configuredProvider: string): boolean {
  const p = voiceProviderOfPath(file);
  return configuredProvider === "edge" && p !== null && p !== "edge";
}
