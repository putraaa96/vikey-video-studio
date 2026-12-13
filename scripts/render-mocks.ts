/** Render semua mock marketing ke PNG untuk diperiksa mata: npx tsx scripts/render-mocks.ts [outDir] */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { MARKETING_MOCKS } from "../core/assets/mock-marketing.js";

const out = path.resolve(process.argv[2] ?? "storage/verification/mocks");
await mkdir(out, { recursive: true });
const sharp = (await import("sharp")).default;
for (const m of MARKETING_MOCKS) {
  const svg = m.svg();
  await writeFile(path.join(out, `${m.id}.svg`), svg);
  await sharp(Buffer.from(svg)).png().toFile(path.join(out, `${m.id}.png`));
  console.log("ok", m.id);
}
