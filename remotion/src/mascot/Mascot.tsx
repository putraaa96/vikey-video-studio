import React from "react";
import { Img, staticFile } from "remotion";
import manifest from "./manifest.json";
import { DefaultMascot } from "./DefaultMascot";
import type { MotionExpression, MotionPose, MotionTemplateId } from "../templates/schema";
import type { MotionTheme } from "../design/tokens";
import type { WordTiming } from "../timeline-types";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — pemilih sumber maskot, prioritas §4.4:
//   (1) aset buatan pemilik bila ada entri pose di src/mascot/manifest.json
//       (file PNG transparan di public/mascot/);
//   (2) DefaultMascot bawaan (SVG buatan kode, karakter 2D orisinal);
//   (3) mascot: off -> komponen ini tidak dipanggil (MascotSlot visible=false).
// ---------------------------------------------------------------------------

interface MascotManifest {
  poses: Partial<Record<MotionPose, string>>;
  expressions: Partial<Record<MotionExpression, string>>;
}

const m = manifest as unknown as MascotManifest;

/** Pose deterministik dari tipe template (bukan keputusan LLM): hook->wave,
 * demo->point, manfaat->idle(happy), penutup->thumbsup. */
export function poseForTemplate(template: MotionTemplateId): MotionPose {
  switch (template) {
    case "kinetic_text":
      return "wave";
    case "phone_mock":
      return "point";
    case "checklist":
      return "point";
    case "cta_card":
      return "thumbsup";
    default:
      return "idle";
  }
}

/** Ekspresi default deterministik per template (manfaat -> happy). */
export function expressionForTemplate(template: MotionTemplateId): MotionExpression {
  switch (template) {
    case "ui_cards":
    case "checklist":
      return "happy";
    case "cta_card":
      return "happy";
    default:
      return "neutral";
  }
}

export const MascotCharacter: React.FC<{
  theme: MotionTheme;
  template: MotionTemplateId;
  pose?: MotionPose;
  expression?: MotionExpression;
  wordTimings?: WordTiming[];
}> = ({ theme, template, pose, expression, wordTimings }) => {
  const resolvedPose = pose ?? poseForTemplate(template);
  const resolvedExpression = expression ?? expressionForTemplate(template);

  // (1) Aset pemilik menang bila pose tersedia di manifest.
  const ownerFile = m.poses?.[resolvedPose];
  if (ownerFile) {
    return <Img src={staticFile(`mascot/${ownerFile}`)} width="100%" height="100%" />;
  }

  // (2) DefaultMascot bawaan.
  return (
    <DefaultMascot
      theme={theme}
      pose={resolvedPose}
      expression={resolvedExpression}
      wordTimings={wordTimings}
    />
  );
};
