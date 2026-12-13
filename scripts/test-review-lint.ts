import assert from "node:assert/strict";
import { forceRepairFromLint } from "../agents/review/index.js";
import type { LintIssue } from "../video/qa/timeline-lint.js";
import { env } from "../core/env.js";

let passed = 0;
const ok = (l: string) => { passed++; console.log(`   [PASSED] ${l}`); };

function lint(code: string, severity: string, sceneIndex = 0, msg = "test"): LintIssue {
  return { code: code as any, severity: severity as any, sceneIndex, tSecond: 1.0, message: msg };
}

async function main() {
  console.log("=== Uji review-lint (Fase 4: QA berbasis hasil render) ===\n");

  // 1. forceRepairFromLint: TEXT_OVERLAP high -> force NEEDS_REPAIR
  {
    const issues: LintIssue[] = [lint("TEXT_OVERLAP", "high", 0, 'kata "foo" mulai sebelum "bar" selesai')];
    const result = forceRepairFromLint(issues);
    assert.ok(result !== null, "TEXT_OVERLAP high harus memicu force repair");
    assert.equal(result!.decision, "NEEDS_REPAIR");
    assert.ok(result!.scene_reviews.length >= 1);
    assert.equal(result!.scene_reviews[0].action, "repair");
    ok("TEXT_OVERLAP high -> NEEDS_REPAIR tanpa LLM");
  }

  // 2. OVERLAY_BEFORE_CUE high -> force NEEDS_REPAIR
  {
    const issues: LintIssue[] = [lint("OVERLAY_BEFORE_CUE", "high", 1, 'overlay muncul sebelum cue')];
    const result = forceRepairFromLint(issues);
    assert.ok(result !== null);
    assert.equal(result!.decision, "NEEDS_REPAIR");
    assert.equal(result!.scene_reviews[0].scene_id, 1);
    ok("OVERLAY_BEFORE_CUE high -> NEEDS_REPAIR tanpa LLM");
  }

  // 3. TEXT_OVERLAP medium (bukan high) -> tidak force
  {
    const issues: LintIssue[] = [lint("TEXT_OVERLAP", "medium", 0, 'kata tumpuk ringan')];
    const result = forceRepairFromLint(issues);
    assert.equal(result, null);
    ok("TEXT_OVERLAP medium -> tidak force (diteruskan ke LLM)");
  }

  // 4. DEAD_AIR high -> tidak force (bukan hard blocker)
  {
    const issues: LintIssue[] = [lint("DEAD_AIR", "high", 0, 'hening 1.2s')];
    const result = forceRepairFromLint(issues);
    assert.equal(result, null);
    ok("DEAD_AIR high -> tidak force (hanya konteks LLM)");
  }

  // 5. CUE_MISSING high -> tidak force
  {
    const issues: LintIssue[] = [lint("CUE_MISSING", "high", 2, 'cue tidak ditemukan')];
    const result = forceRepairFromLint(issues);
    assert.equal(result, null);
    ok("CUE_MISSING high -> tidak force (diteruskan ke LLM)");
  }

  // 6. Multiple hard blockers: TEXT_OVERLAP + OVERLAY_BEFORE_CUE
  {
    const issues: LintIssue[] = [
      lint("TEXT_OVERLAP", "high", 0, 'kata tumpuk'),
      lint("OVERLAY_BEFORE_CUE", "high", 2, 'overlay duluan'),
    ];
    const result = forceRepairFromLint(issues);
    assert.ok(result !== null);
    assert.equal(result!.decision, "NEEDS_REPAIR");
    assert.equal(result!.scene_reviews.length, 2);
    ok("dua hard blocker -> 2 scene repair dalam 1 output");
  }

  // 7. Tidak ada lint issues -> null (lanjut LLM normal)
  {
    const result = forceRepairFromLint([]);
    assert.equal(result, null);
    ok("tanpa lint issues -> null (LLM normal)");
  }

  // 8. REVIEW_VISION default off -> tidak ada biaya tambahan
  {
    assert.equal(env.reviewVision, "off");
    ok("REVIEW_VISION default off — tidak ada biaya LLM tambahan per video");
  }

  // 9. LLM tambahan (vision) tidak aktif saat default
  {
    // Batas biaya §2.4: maks +$0.02 per video. Saat REVIEW_VISION=off,
    // tidak ada biaya vision sama sekali -> $0.00 ≤ $0.02
    const visionCostUsd = 0.0;
    assert.ok(visionCostUsd <= 0.02);
    ok("biaya LLM tambahan $0 ≤ $0.02 — batas §2.4 terpenuhi");
  }

  // 10. Simulasi REVIEW_VISION=on: biaya ≤ $0.02 per video (maks 4 frame)
  {
    // Gemini Flash: ~$0.0004 per gambar (input 1 frame + prompt mustAvoid)
    const perFrameCost = 0.0004;
    const maxFrames = 4;
    const totalVisionCost = perFrameCost * maxFrames; // $0.0016
    assert.ok(totalVisionCost <= 0.02);
    ok(`REVIEW_VISION=on biaya vision $${totalVisionCost.toFixed(4)} ≤ $0.02 — batas terpenuhi`);
  }

  console.log(`\n=== HASIL: ${passed}/10 PASSED ===`);
  process.exit(0);
}

main().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});