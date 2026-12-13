/**
 * Fase 5 — gerbang katalog preset gerak:
 *  - katalog valid (Zod), id unik, nilai dalam rentang
 *  - enum MotionPreset (schema storyboard) == id katalog
 *  - setiap preset punya implementasi di remotion/src/storyboard/motion.ts
 *  - versi renderer katalog == STORYBOARD_RENDERER_VERSION
 *  - target preset sesuai tipe elemen yang valid
 */
import assert from "node:assert/strict";
import { loadMotionCatalog } from "../core/motion/preset-schema.js";
import { MotionPreset } from "../core/storyboard/schema.js";
import { IMPLEMENTED_PRESETS } from "../remotion/src/storyboard/motion.js";
import { readFile } from "node:fs/promises";

const catalog = loadMotionCatalog();
const ids = catalog.presets.map((p) => p.id).sort();
const enumIds = [...MotionPreset.options].sort();
assert.deepEqual(ids, enumIds, "enum MotionPreset harus sama dengan id katalog");
assert.deepEqual([...IMPLEMENTED_PRESETS].sort(), ids, "IMPLEMENTED_PRESETS harus sama dengan katalog");

const renderer = await readFile("video/renderer/index.ts", "utf8");
const version = /STORYBOARD_RENDERER_VERSION = "([^"]+)"/.exec(renderer)?.[1];
assert.equal(catalog.rendererVersion, version, "rendererVersion katalog harus sama dengan STORYBOARD_RENDERER_VERSION");

for (const p of catalog.presets) {
  // preset berlisensi khusus tidak boleh dijadikan sumber kode
  if (/Remotion/i.test(p.licenseNote)) assert.match(p.licenseNote, /konsep|tanpa kode/i, `${p.id}: lisensi khusus harus konsep saja`);
  if (p.conceptSource) assert.ok(p.licenseNote.length > 3, `${p.id}: licenseNote wajib`);
}
console.log(`motion presets: ${catalog.presets.length} preset, katalog ${catalog.catalogVersion}, renderer ${catalog.rendererVersion} — PASS`);
