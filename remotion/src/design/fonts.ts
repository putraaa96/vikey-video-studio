import { continueRender, delayRender, staticFile } from "remotion";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — font bundel LOKAL (§4.3: render tidak boleh bergantung
// jaringan/font OS). File di public/fonts/, lisensi terbuka (OFL):
//   - Bricolage Grotesque 800 (display) — SIL Open Font License 1.1
//   - JetBrains Mono 500 (mono) — SIL Open Font License 1.1
// delayRender menahan frame pertama sampai font siap supaya render headless
// tidak merender dengan fallback sebelum font termuat.
// ---------------------------------------------------------------------------

const FACES: Array<{ family: string; file: string; weight: string; style?: string }> = [
  { family: "Bricolage Grotesque", file: "fonts/BricolageGrotesque-800.woff2", weight: "800" },
  { family: "JetBrains Mono", file: "fonts/JetBrainsMono-500.woff2", weight: "500" },
];

let started = false;

export function ensureFonts(): void {
  if (started || typeof document === "undefined") return;
  started = true;
  const handle = delayRender("vikey-fonts");
  try {
    const loads = FACES.map(async (f) => {
      const face = new FontFace(f.family, `url(${staticFile(f.file)})`, { weight: f.weight, style: f.style ?? "normal" });
      await face.load();
      (document.fonts as unknown as { add: (face: FontFace) => void }).add(face);
    });
    Promise.all(loads).then(async () => {
      const checks = await Promise.all([
        document.fonts.load('800 110px "Bricolage Grotesque"', "AaBbCc✓"),
        document.fonts.load('500 34px "JetBrains Mono"', "AaBbCc0123✓"),
      ]);
      const ready = checks.every(Boolean)
        && document.fonts.check('800 110px "Bricolage Grotesque"', "AaBbCc")
        && document.fonts.check('500 34px "JetBrains Mono"', "AaBbCc0123");
      if (!ready) throw new Error("Required local fonts failed readiness check");
      continueRender(handle);
    }).catch((error) => {
      console.error("[FONT_READINESS_FAILED]", error);
      throw error;
    });
  } catch (error) {
    console.error("[FONT_LOAD_FAILED]", error);
    throw error;
  }
}
