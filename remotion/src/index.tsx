import React from "react";
import { AbsoluteFill, registerRoot, Composition } from "remotion";
import { VikeyVideo, MotionSceneContent, StoryboardLayer } from "./Video";
import { MoodboardSheet, sheetSize, type MoodboardSheetProps } from "./MoodboardSheet";
import { exampleTimeline, type Timeline } from "./timeline-types";
import { KineticTextPropsSchema, MotionSpecSchema } from "./templates/schema";
import { resolveTheme } from "./design/tokens";
import { resolveStyleTheme } from "../../core/storyboard/themes";
import { HudLabel } from "./design/HudLabel";
import { SceneTransition } from "./design/SceneTransition";
import { safeAreaInsetStyle } from "./design/safe-area";
import { KineticText } from "./templates/KineticText";
import { ensureFonts } from "./design/fonts";
import { SkitVideo } from "./skit/SkitVideo";
import { budgetKeluarga } from "./skit/scripts/budget-keluarga";
import { SKIT_FPS, skitDurationFrames, type SkitProps } from "./skit/types";
import { BiruCsTest, BIRU_CS_FPS, BIRU_CS_FRAMES } from "./drama/BiruCsTest";
import { DramaSiBiru, DRAMA_FPS, DRAMA_FRAMES } from "./drama/DramaSiBiru";
import { EduKeran, EDU_FPS, EDU_FRAMES } from "./edu/EduKeran";
import { EduCharger, CHARGER_FPS, CHARGER_FRAMES } from "./edu/EduCharger";
import { EduBaju, BAJU_FPS, BAJU_FRAMES } from "./edu/EduBaju";

// Scaffold fix (PROMPT-v2 §2.2): entry Remotion adalah .tsx (berisi JSX),
// import tanpa ekstensi (webpack Remotion tidak resolve "./Video.js").

ensureFonts();

// ---------------------------------------------------------------------------
// Komposisi uji gerbang Fase 2: kinetic_text sederhana di atas sistem desain
// (tema light/accent/dark + HudLabel + safe area + transisi). Tema dipilih
// lewat inputProps (lihat props/motion-test-*.json).
// ---------------------------------------------------------------------------
const MotionTest: React.FC<{
  theme: "light" | "accent" | "dark";
  brandAccent?: string | null;
  text: string;
  emphasis?: string[];
}> = ({ theme, brandAccent, text, emphasis = [] }) => {
  const parsed = KineticTextPropsSchema.safeParse({ text, emphasis });
  const safe = parsed.success ? parsed.data : { text: "props tidak valid (fallback)", emphasis: [] as string[] };
  const resolved = resolveTheme(theme, brandAccent);

  return (
    <AbsoluteFill style={{ backgroundColor: resolved.bg }}>
      <AbsoluteFill style={safeAreaInsetStyle(1080, 1920)}>
        <HudLabel label={`motion test · ${resolved.name}`} theme={resolved} />
        <SceneTransition kind="fade" frames={10}>
          <KineticText text={safe.text} emphasis={safe.emphasis} theme={resolved} />
        </SceneTransition>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------
// Fase 3 — komposisi SATU scene motion (render per-scene di jalur
// RENDERER=hybrid/motion): props = spec template (divalidasi zod) + timing
// kata scene-relatif + durasi frame. Durasi komposisi dihitung dari props
// via calculateMetadata (kontrak: durasi segmen = durasi scene ±1 frame).
// Video-only: audio di-mux FFmpeg pada tahap akhir.
// ---------------------------------------------------------------------------
export const MotionSceneRoot: React.FC<MotionSceneProps> = ({ specJson, brandAccent, wordTimings, durationInFrames, storyboard }) => {
  const parsed = MotionSpecSchema.safeParse(specJson);
  return (
    <AbsoluteFill style={{ backgroundColor: parsed.success ? resolveTheme(parsed.data.theme, brandAccent).bg : "#0E0F14" }}>
      <MotionSceneContent
        specJson={specJson}
        brandAccent={brandAccent}
        wordTimings={wordTimings}
        durationInFrames={durationInFrames}
        storyboard={storyboard}
      />
    </AbsoluteFill>
  );
};

type MotionSceneProps = {
  specJson: unknown;
  brandAccent?: string | null;
  wordTimings?: Array<{ word: string; startMs: number; endMs: number }>;
  durationInFrames: number;
  storyboard?: import("./timeline-types").TimelineScene["storyboard"];
};

// Fase 4B — still storyboard-only untuk moodboard. Memakai StoryboardLayer yang
// SAMA dengan render MP4 (tanpa template motion lama) sehingga moodboard dan
// video tidak bisa berbeda desain. Dirender via `remotion still --frame=N`.
export const StoryboardStillRoot: React.FC<{
  storyboard: NonNullable<import("./timeline-types").TimelineScene["storyboard"]>;
  theme?: "light" | "accent" | "dark";
  brandAccent?: string | null;
  settled?: boolean;
  wordTimings?: Array<{ startMs: number }>;
  assets?: Record<string, { src: string; width: number; height: number }>;
  themeId?: string;
}> = ({ storyboard, theme = "light", brandAccent, settled = true, wordTimings, assets, themeId }) => (
  <AbsoluteFill style={{ backgroundColor: themeId ? resolveStyleTheme(themeId).colors.bg : resolveTheme(theme, brandAccent).bg }}>
    <StoryboardLayer storyboard={storyboard} settled={settled} wordTimings={wordTimings} assets={assets} themeId={themeId} />
  </AbsoluteFill>
);

// Fase 5 — scene storyboard penuh (video final): storyboard v2 adalah SATU-SATUNYA
// visual; cue token menggerakkan elemen lewat wordTimings scene.
export const StoryboardSceneRoot: React.FC<{
  storyboard: NonNullable<import("./timeline-types").TimelineScene["storyboard"]>;
  wordTimings?: Array<{ startMs: number }>;
  durationInFrames: number;
  brandAccent?: string | null;
  boundaryIn?: { type: string; durationMs: number };
  boundaryOut?: { type: string; durationMs: number };
  assets?: Record<string, { src: string; width: number; height: number }>;
  themeId?: string;
}> = ({ storyboard, wordTimings, boundaryIn, boundaryOut, assets, themeId }) => (
  <AbsoluteFill style={{ backgroundColor: resolveStyleTheme(themeId).colors.bg }}>
    <StoryboardLayer storyboard={storyboard} wordTimings={wordTimings} boundaryIn={boundaryIn} boundaryOut={boundaryOut} assets={assets} themeId={themeId} />
  </AbsoluteFill>
);

const motionSceneMeta =(options: { props: MotionSceneProps }): { durationInFrames: number } => {
  return { durationInFrames: Math.max(1, Math.round(options.props.durationInFrames || 90)) };
};

const base = exampleTimeline();

// VikeyVideo: komposisi maksimum 30 dtk (900 frame) — render penuh memilih
// rentang frame sesuai totalDurationSeconds timeline (mis. bench 25 dtk).
const defaultProps: Timeline = {
  ...base,
  totalDurationSeconds: 30,
  scenes: base.scenes.map((s) => ({ ...s, endSecond: 30 })),
};

const Root: React.FC = () => (
  <>
    <Composition
      id="VikeyVideo"
      component={VikeyVideo}
      durationInFrames={defaultProps.totalDurationSeconds * defaultProps.fps}
      fps={defaultProps.fps}
      width={defaultProps.width}
      height={defaultProps.height}
      defaultProps={defaultProps}
    />
    <Composition
      id="MotionTest"
      component={MotionTest}
      durationInFrames={150}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{
        theme: "light",
        brandAccent: null,
        text: "Konten bagus itu soal timing, bukan keberuntungan.",
        emphasis: ["timing"],
      }}
    />
    <Composition
      id="MotionScene"
      component={MotionSceneRoot}
      durationInFrames={90}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{
        specJson: { template: "kinetic_text", props: { text: "Contoh scene motion." }, theme: "light" },
        brandAccent: null,
        wordTimings: [],
        durationInFrames: 90,
      }}
      calculateMetadata={motionSceneMeta}
    />
    <Composition
      id="MoodboardSheet"
      component={MoodboardSheet}
      durationInFrames={1}
      fps={30}
      width={1500}
      height={1500}
      defaultProps={{ title: "Moodboard", subtitle: "", beats: [], cols: 5, palette: [], rules: [] } as MoodboardSheetProps}
      calculateMetadata={(({ props }: { props: MoodboardSheetProps }) => sheetSize(props.beats.length, props.cols)) as never}
    />
    <Composition
      id="StoryboardScene"
      component={StoryboardSceneRoot}
      durationInFrames={90}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ storyboard: { elements: [] } as never, wordTimings: [], durationInFrames: 90, brandAccent: null }}
      calculateMetadata={motionSceneMeta as never}
    />
    <Composition
      id="StoryboardStill"
      component={StoryboardStillRoot}
      durationInFrames={600}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ storyboard: { elements: [] } as never, theme: "light" as const, brandAccent: null }}
    />
    {/* Drama Marketing: uji gerak panel 7 (Si Biru jadi CS), 60 fps. */}
    <Composition
      id="DramaBiruCsTest"
      component={BiruCsTest}
      durationInFrames={BIRU_CS_FRAMES}
      fps={BIRU_CS_FPS}
      width={1080}
      height={1920}
    />
    {/* Drama Marketing #1 "CS-nya juga aku"; durasi dari panjang suara. */}
    <Composition
      id="DramaSiBiru"
      component={DramaSiBiru}
      durationInFrames={DRAMA_FRAMES}
      fps={DRAMA_FPS}
      width={1080}
      height={1920}
    />
    {/* Edukasi #1 "seal tape"; durasi dari panjang suara. */}
    <Composition id="EduKeran" component={EduKeran} durationInFrames={EDU_FRAMES} fps={EDU_FPS} width={1080} height={1920} />
    <Composition id="EduCharger" component={EduCharger} durationInFrames={CHARGER_FRAMES} fps={CHARGER_FPS} width={1080} height={1920} />
    <Composition id="EduBaju" component={EduBaju} durationInFrames={BAJU_FRAMES} fps={BAJU_FPS} width={1080} height={1920} />
    {/* Skit Studio: skit dua karakter; durasi dari jumlah detik semua beat. */}
    <Composition
      id="Skit"
      component={SkitVideo}
      durationInFrames={skitDurationFrames(budgetKeluarga)}
      fps={SKIT_FPS}
      width={1080}
      height={1920}
      defaultProps={{ beats: budgetKeluarga }}
      calculateMetadata={(({ props }: { props: SkitProps }) => ({ durationInFrames: skitDurationFrames(props.beats, props.voice) })) as never}
    />
  </>
);

registerRoot(Root);
