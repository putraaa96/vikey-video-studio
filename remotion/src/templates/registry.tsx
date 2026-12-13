import React from "react";
import type { MotionSpec } from "./schema";
import { KineticText } from "./KineticText";
import { PhoneMock } from "./PhoneMock";
import { UiCards } from "./UiCards";
import { Checklist } from "./Checklist";
import { CtaCard } from "./CtaCard";
import type { MotionTheme } from "../design/tokens";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 3 — registry template WAJIB (kinetic_text, phone_mock,
// ui_cards, checklist, cta_card). Template opsional (before_after,
// stat_counter) sengaja BELUM terdaftar: registry mengembalikan null (bukan
// placeholder palsu) + TODO — skema bentuknya sudah dikunci di schema.ts.
// ---------------------------------------------------------------------------

export interface TemplateHostProps {
  spec: MotionSpec;
  theme: MotionTheme;
  wordTimings?: import("../timeline-types").WordTiming[];
  durationInFrames?: number;
}

export const MOTION_TEMPLATES: Partial<Record<MotionSpec["template"], React.FC<TemplateHostProps> | null>> = {
  kinetic_text: ({ spec, theme, wordTimings, durationInFrames }) => {
    if (spec.template !== "kinetic_text") return null;
    return <KineticText {...spec.props} theme={theme} wordTimings={wordTimings} durationInFrames={durationInFrames} />;
  },
  phone_mock: ({ spec, theme, wordTimings, durationInFrames }) => {
    if (spec.template !== "phone_mock") return null;
    return <PhoneMock {...spec.props} theme={theme} wordTimings={wordTimings} durationInFrames={durationInFrames} />;
  },
  ui_cards: ({ spec, theme, wordTimings, durationInFrames }) => {
    if (spec.template !== "ui_cards") return null;
    return <UiCards {...spec.props} theme={theme} wordTimings={wordTimings} durationInFrames={durationInFrames} />;
  },
  checklist: ({ spec, theme, wordTimings, durationInFrames }) => {
    if (spec.template !== "checklist") return null;
    return <Checklist {...spec.props} theme={theme} wordTimings={wordTimings} durationInFrames={durationInFrames} />;
  },
  cta_card: ({ spec, theme, wordTimings, durationInFrames }) => {
    if (spec.template !== "cta_card") return null;
    return <CtaCard {...spec.props} theme={theme} wordTimings={wordTimings} durationInFrames={durationInFrames} />;
  },
  // TODO (opsional, kerangka): before_after — render dua panel sebelum/sesudah;
  // stat_counter — angka counter berjalan. Skema sudah ada; jangan setengah jadi.
  before_after: null,
  stat_counter: null,
};

export function resolveMotionTemplate(id: MotionSpec["template"]): React.FC<TemplateHostProps> | null {
  return MOTION_TEMPLATES[id] ?? null;
}
