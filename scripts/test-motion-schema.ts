import assert from "node:assert/strict";
import {
  MOTION_SCHEMA_VERSION,
  MOTION_TEMPLATE_IDS,
  MotionSpecSchema,
  KineticTextPropsSchema,
  ChecklistPropsSchema,
  MotionThemeNameSchema,
  MotionPoseSchema,
  parseMotionSpec,
} from "../remotion/src/templates/schema.js";

// Gerbang Fase 2: skema zod TOLAK props liar, TERIMA props valid, dan file
// skema yang SAMA diimpor identik oleh backend (import NodeNext `.js` ->
// `.ts` dari scripts/ ke remotion/src — satu sumber, tanpa duplikasi).

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

function main() {
  console.log("=== Skema template motion: props valid diterima ===");

  // 1. kinetic_text valid (dengan default emphasis).
  const k = KineticTextPropsSchema.safeParse({ text: "Halo dunia, ini konten pertama." });
  assert.ok(k.success, "kinetic_text valid");
  assert.deepEqual(k.success && k.data.emphasis, [], "emphasis default []");
  ok("kinetic_text valid diterima; emphasis dapat default []");

  // 2. Spec lengkap tiap template diterima via union discriminated.
  const validSpecs = [
    { template: "kinetic_text", props: { text: "Hook pembuka." }, theme: "dark" },
    { template: "phone_mock", props: { header: "Daftar produk", rows: [{ title: "Kaos oversize" }, { title: "Kemeja flanel", tag: "baru" }], actionLabel: "Lihat semua", actionCue: "lihat semua" } },
    { template: "ui_cards", props: { cards: [{ hud: "MANFAAT", title: "Hemat waktu", items: ["Draft otomatis"] }] } },
    { template: "checklist", props: { items: [{ text: "Riset topik", cue: "pertama" }, { text: "Susun hook" }] } },
    { template: "cta_card", props: { brandName: "Toko Kita", points: ["Pilih", "Simpan"], ctaText: "Simpan dulu" } },
    { template: "before_after", props: { beforeText: "Manual", afterText: "Otomatis" } },
    { template: "stat_counter", props: { value: "3x", label: "Lebih cepat" } },
  ];
  for (const s of validSpecs) {
    const r = MotionSpecSchema.safeParse(s);
    assert.ok(r.success, `spec valid: ${s.template}`);
  }
  ok(`7 spec valid (satu per template) diterima: ${validSpecs.map((s) => s.template).join(", ")}`);

  // 2b. Fase 3: flag maskot + actionCue.
  const withMascotOff = MotionSpecSchema.safeParse({ template: "kinetic_text", props: { text: "tes" }, mascot: false });
  assert.ok(withMascotOff.success && withMascotOff.data.mascot === false, "mascot:false diterima");
  const mascotDefault = MotionSpecSchema.safeParse({ template: "kinetic_text", props: { text: "tes" } });
  assert.ok(mascotDefault.success && mascotDefault.data.mascot === true, "mascot default true");
  ok("Fase 3: flag mascot (default true) + actionCue phone_mock diterima");

  console.log("\n=== Props liar DITOLAK ===");

  // 3. Key tidak dikenal -> ditolak (strict).
  const wild = KineticTextPropsSchema.safeParse({ text: "Halo", gradient: "rainbow", layout: "bebas" });
  assert.ok(!wild.success, "props liar (key asing) ditolak");
  ok("props liar (key asing: gradient/layout) DITOLAK oleh .strict()");

  // 4. Template tidak dikenal.
  assert.ok(!MotionSpecSchema.safeParse({ template: "hologram", props: {} }).success, "template asing ditolak");
  ok("template tidak dikenal ('hologram') ditolak");

  // 5. Theme/pose di luar enum.
  assert.ok(!MotionThemeNameSchema.safeParse("sepia").success, "theme asing ditolak");
  assert.ok(!MotionPoseSchema.safeParse("backflip").success, "pose asing ditolak");
  ok("theme 'sepia' & pose 'backflip' di luar enum ditolak");

  // 6. Props salah bentuk per template.
  assert.ok(!MotionSpecSchema.safeParse({ template: "phone_mock", props: { header: "x", rows: [{ title: "satu" }], actionLabel: "ok" } }).success,
    "phone_mock rows < 2 ditolak");
  assert.ok(!MotionSpecSchema.safeParse({ template: "ui_cards", props: { cards: [] } }).success, "ui_cards tanpa kartu ditolak");
  assert.ok(!MotionSpecSchema.safeParse({ template: "ui_cards", props: { cards: [{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }] } }).success,
    "ui_cards > 3 kartu ditolak");
  assert.ok(!ChecklistPropsSchema.safeParse({ items: [{ text: "satu" }] }).success, "checklist < 2 item ditolak");
  assert.ok(!KineticTextPropsSchema.safeParse({ text: "" }).success, "kinetic_text text kosong ditolak");
  ok("bentuk salah: phone_mock rows<2, ui_cards 0/>3 kartu, checklist<2 item, text kosong — semua ditolak");

  // 7. props template A dengan template B (union tertutup).
  assert.ok(!MotionSpecSchema.safeParse({ template: "phone_mock", props: { text: "hook" } }).success,
    "props kinetic_text di bingkai phone_mock ditolak");
  ok("props template A di bingkai template B ditolak");

  // 8. theme boleh hilang (default light), tapi tidak boleh salah nilai.
  const t = MotionSpecSchema.safeParse({ template: "kinetic_text", props: { text: "tes" } });
  assert.ok(t.success && t.data.theme === "light", "theme default light");
  ok("theme opsional -> default 'light'");

  console.log("\n=== Satu sumber: diimpor identik oleh backend ===");

  // 9. File skema yang sama diimpor dari backend (../remotion/src/...) —
  //    helper parse bekerja, versi skema ada, daftar id lengkap.
  const viaHelper = parseMotionSpec({ template: "kinetic_text", props: { text: "dari backend" } });
  assert.ok(viaHelper && viaHelper.template === "kinetic_text", "parseMotionSpec via backend import");
  assert.equal(parseMotionSpec({ template: "ngasal" }), null, "parseMotionSpec null untuk input liar");
  assert.equal(MOTION_SCHEMA_VERSION, 2, "MOTION_SCHEMA_VERSION terdefinisi (v2: flag mascot + actionCue)");
  assert.deepEqual([...MOTION_TEMPLATE_IDS], ["kinetic_text", "phone_mock", "ui_cards", "checklist", "cta_card", "before_after", "stat_counter"]);
  ok("import path backend -> file skema REMOTION yang sama (tanpa duplikat); MOTION_SCHEMA_VERSION=2; 7 id template lengkap");

  console.log(`\n=== Semua ${passed} kelompok uji motion-schema lolos ===`);
}

main();
