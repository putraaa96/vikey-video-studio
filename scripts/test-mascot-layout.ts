import assert from "node:assert/strict";
import {
  CONTENT_BOXES,
  MASCOT_LAYOUT,
  checkAllMascotLayouts,
  checkMascotLayout,
  mascotBoxForTemplate,
  subtitleZone,
} from "../remotion/src/design/mascot-layout.js";
import { SAFE_AREA, safeAreaBox } from "../remotion/src/design/safe-area.js";
import { MOTION_TEMPLATE_IDS } from "../remotion/src/templates/schema.js";
import { poseForTemplate, expressionForTemplate } from "../remotion/src/mascot/Mascot.js";

// ---------------------------------------------------------------------------
// Gerbang Fase 3 — test-mascot-layout: bounding box maskot TIDAK beririsan
// dengan zona subtitle maupun kotak konten utama pada tiap template, dan
// seluruhnya berada di dalam safe area (§4.4). Modul layout MURNI yang sama
// dipakai komponen (Video.tsx + template) -> yang diuji = yang dirender.
// ---------------------------------------------------------------------------

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

const WAJIB = ["kinetic_text", "phone_mock", "ui_cards", "checklist", "cta_card"] as const;

function main() {
  console.log("=== Layout maskot: dalam safe area, tanpa tabrakan (5 template wajib) ===");

  const required = MOTION_TEMPLATE_IDS.filter((t): t is typeof WAJIB[number] => (WAJIB as readonly string[]).includes(t));
  assert.equal(required.length, 5, "5 template wajib ada di skema");
  const results = checkAllMascotLayouts([...required]);

  for (const r of results) {
    assert.ok(r.withinSafeArea, `${r.template}: maskot di dalam safe area`);
    assert.ok(!r.overlapsContent, `${r.template}: maskot TIDAK menutupi konten utama`);
    assert.ok(!r.overlapsSubtitle, `${r.template}: maskot TIDAK menyentuh zona subtitle`);
    console.log(
      `   - ${r.template.padEnd(13)} maskot(${r.mascot.left},${r.mascot.top})->(${r.mascot.right},${r.mascot.bottom}) ` +
      `konten(bawah=${r.content.bottom}) aman`,
    );
  }
  ok(`5 template wajib: safe area + tanpa tabrakan konten + tanpa tabrakan subtitle`);

  console.log("\n=== Zona subtitle & tepi safe area ===");

  // 2. Zona subtitle = 380px terbawah (di bawah safe area).
  const sub = subtitleZone();
  assert.equal(sub.top, 1920 - SAFE_AREA.bottom, "zona subtitle mulai di 1920-380");
  assert.equal(sub.bottom, 1920);
  ok(`zona subtitle = y ${sub.top}..${sub.bottom} (380px terbawah, area UI platform)`);

  // 3. Maskot menempel tepat pada tepi bawah safe area (tidak melebihi).
  for (const t of required) {
    const box = mascotBoxForTemplate(t);
    assert.equal(box.bottom, 1920 - SAFE_AREA.bottom, `${t}: dasar maskot = tepi safe area`);
    const safe = safeAreaBox();
    assert.ok(box.top >= safe.top && box.left >= safe.left && box.right <= safe.right, `${t}: maskot di dalam safe area`);
  }
  ok("dasar maskot tepat di tepi safe area bawah untuk semua template");

  console.log("\n=== Ukuran & posisi per template masuk akal ===");

  // 4. Ukuran maskot 240-320px dan posisi dikenal.
  for (const t of required) {
    const l = MASCOT_LAYOUT[t];
    assert.ok(l.size >= 240 && l.size <= 320, `${t}: ukuran ${l.size}px wajar`);
    assert.ok(["bottom-left", "bottom-right", "bottom-center"].includes(l.position));
    // Konten berhenti di atas kotak maskot BILA irisan horizontal (mis. HP
    // phone_mock sengaja di kiri, maskot di kanan — x tidak beririsan).
    const c = CONTENT_BOXES[t];
    const m = mascotBoxForTemplate(t);
    const xOverlap = c.left < m.right && m.left < c.right;
    if (xOverlap) {
      assert.ok(c.bottom <= m.top + 2, `${t}: konten berhenti di atas kotak maskot`);
    } else {
      assert.ok(c.right <= m.left + 2 || c.left >= m.right - 2, `${t}: konten terpisah horizontal dari maskot`);
    }
  }
  ok("ukuran 240-320px; konten utama tidak pernah masuk area maskot");

  console.log("\n=== Pose & ekspresi deterministik per template ===");

  // 5. Hook->wave, demo->point, penutup->thumbsup; manfaat -> happy.
  assert.equal(poseForTemplate("kinetic_text"), "wave", "hook -> wave");
  assert.equal(poseForTemplate("phone_mock"), "point", "demo -> point");
  assert.equal(poseForTemplate("cta_card"), "thumbsup", "penutup -> thumbsup");
  assert.equal(expressionForTemplate("ui_cards"), "happy", "manfaat -> happy");
  assert.equal(expressionForTemplate("checklist"), "happy", "checklist -> happy");
  assert.equal(expressionForTemplate("kinetic_text"), "neutral", "hook -> neutral");
  ok("pose/ekspresi: hook=wave/neutral, demo=point, manfaat=happy, penutup=thumbsup/happy");

  console.log(`\n=== Semua ${passed} kelompok uji mascot-layout lolos ===`);
}

main();
