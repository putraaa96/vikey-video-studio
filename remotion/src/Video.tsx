import React, { useEffect } from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { Timeline } from "./timeline-types";
import { resolveTheme } from "./design/tokens";
import { SceneTransition } from "./design/SceneTransition";
import { MotionSpecSchema } from "./templates/schema";
import { resolveMotionTemplate } from "./templates/registry";
import { MASCOT_LAYOUT } from "./design/mascot-layout";
import { MascotSlot } from "./design/MascotSlot";
import { MascotCharacter, expressionForTemplate, poseForTemplate } from "./mascot/Mascot";
import { ensureFonts } from "./design/fonts";
import { StoryboardHeading } from "./storyboard/Heading";
import { StoryboardCaption, StoryboardCaptionPages } from "./storyboard/Caption";
import { StoryboardCard } from "./storyboard/Card";
import { StoryboardBarChart, StoryboardChecklist } from "./storyboard/Data";
import { StoryboardScreen, type ScreenInfo } from "./storyboard/Screen";
import { StoryboardSticker } from "./storyboard/Sticker";
import { StoryboardHero } from "./storyboard/Hero";
import { StoryboardProp } from "./storyboard/Prop";
import { StoryboardWordLabel, type WordLabelItem } from "./storyboard/WordLabel";
import { textStyle, colorOf, STYLE_COLORS, type StoryboardTextToken } from "../../core/storyboard/tokens";
import { elementPose, makeTokenTime } from "./storyboard/motion";
import { StoryboardTag, StoryboardText, StoryboardChatWindow, StoryboardChatBubble, StoryboardButton, StoryboardConnector, DotGrid, GridLines } from "./storyboard/Elements";
import { applyTheme } from "../../core/storyboard/themes";

// ---------------------------------------------------------------------------
// PROMPT-v2 Fase 2/3 — root Remotion mengikuti Timeline v2 (scenes,
// wordTimings, voiceStartMs/voiceEndMs, audio per scene). Kontrak §3:
// Timeline/TimelineScene hanya BERTAMBAH field opsional; bentuk di sini
// di-mirror di timeline-types.ts.
// Scene dengan scene.motion yang lolos zod dirender template motion + maskot
// (§4.4: posisi per template, prioritas aset pemilik > DefaultMascot > off);
// scene tanpa motion / props liar -> latar tema netral yang jujur (fallback
// FFmpeg tetap jalur default RENDERER=ffmpeg).
// ---------------------------------------------------------------------------

ensureFonts();

/** Satu scene motion penuh (template + maskot) — dipakai VikeyVideo DAN
 * komposisi MotionScene (render per-scene di jalur RENDERER=hybrid/motion). */
export const MotionSceneContent: React.FC<{
  specJson: unknown;
  brandAccent?: string | null;
  wordTimings?: import("./timeline-types").WordTiming[];
  durationInFrames?: number;
  storyboard?: import("./timeline-types").TimelineScene["storyboard"];
}> = ({ specJson, brandAccent, wordTimings, durationInFrames, storyboard }) => {
  const parsed = MotionSpecSchema.safeParse(specJson);
  if (!parsed.success) return null;
  const spec = parsed.data;
  const Template = resolveMotionTemplate(spec.template);
  const theme = resolveTheme(spec.theme, brandAccent);
  if (!Template) return null;

  const mascotLayout = MASCOT_LAYOUT[spec.template];
  const mascotPose = spec.mascotPose ?? poseForTemplate(spec.template);
  const mascotExpression = spec.mascotExpression ?? expressionForTemplate(spec.template);

  return (
    <>
      <Template spec={spec} theme={theme} wordTimings={wordTimings} durationInFrames={durationInFrames} />
      {storyboard ? <StoryboardLayer storyboard={storyboard} wordTimings={wordTimings} /> : null}
      {/* §4.4: off -> tidak dirender; slot selalu di dalam safe area. */}
      <MascotSlot position={mascotLayout.position} size={mascotLayout.size} visible={spec.mascot}>
        <MascotCharacter
          theme={theme}
          template={spec.template}
          pose={mascotPose}
          expression={mascotExpression}
          wordTimings={wordTimings}
        />
      </MascotSlot>
    </>
  );
};

export const StoryboardLayer: React.FC<{
  storyboard: NonNullable<import("./timeline-types").TimelineScene["storyboard"]>;
  wordTimings?: Array<{ word?: string; startMs: number; endMs?: number }>;
  /** true = pose akhir semua elemen (still/moodboard) */
  settled?: boolean;
  /** true = log pengukuran layout per frame (hanya untuk verifikasi/gate; mahal) */
  measure?: boolean;
  /** transisi masuk/keluar di batas beat (dihitung di level timeline, bukan di storyboard) */
  boundaryIn?: { type: string; durationMs: number };
  boundaryOut?: { type: string; durationMs: number };
  /** aset layar (id → data URI) yang disuntik renderer; tidak disimpan di storyboard */
  assets?: Record<string, { src: string; width: number; height: number }>;
  /** tema warna + pola latar (kosong = bawaan krem-oranye) */
  themeId?: string;
}> = ({ storyboard, wordTimings, settled = false, measure = false, boundaryIn, boundaryOut, assets, themeId }) => {
  // HARUS sebelum komponen anak membaca token warna (tabel token dimutasi per render page)
  const theme = applyTheme(themeId, STYLE_COLORS);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const beatMeta = (storyboard as { beat?: { startTokenId?: string } }).beat;
  const tokenMs = makeTokenTime(beatMeta?.startTokenId, wordTimings);
  useEffect(() => {
    if (!measure) return;
    const canvas = document.querySelector("[data-storyboard-canvas]")?.getBoundingClientRect();
    const measurements = storyboard.elements.map((element) => {
      const node = document.querySelector(`[data-storyboard-id="${String(element.id)}"]`);
      const rect = node?.getBoundingClientRect();
      return rect ? { id: String(element.id), x: rect.x - (canvas?.x ?? 0), y: rect.y - (canvas?.y ?? 0), width: rect.width, height: rect.height } : { id: String(element.id), missing: true };
    });
    const intrinsic = Array.from(document.querySelectorAll<HTMLElement>("[data-storyboard-probe]"), (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects());
      const ys = [...new Set(rects.map((r) => Math.round(r.y * 100) / 100))];
      return {
        id: node.dataset.storyboardProbe,
        token: node.dataset.storyboardTextToken,
        naturalWidth: node.getBoundingClientRect().width,
        naturalHeight: node.getBoundingClientRect().height,
        lineCount: ys.length,
        scrollWidth: node.scrollWidth,
        scrollHeight: node.scrollHeight,
        clientWidth: node.clientWidth,
        clientHeight: node.clientHeight,
        expectedHeight: Number(node.dataset.storyboardExpectedHeight ?? 0),
        overflowX: node.scrollWidth > node.clientWidth + 1,
        overflowY: node.getBoundingClientRect().height > Number(node.dataset.storyboardExpectedHeight ?? 0) + 0.5,
      };
    });
    console.log(`[STORYBOARD_MEASURE frame=${frame}] ${JSON.stringify(measurements)}`);
    console.log(`[STORYBOARD_INTRINSIC_MEASURE frame=${frame}] ${JSON.stringify(intrinsic)}`);
  }, [frame, storyboard.elements, measure]);
  const bgRaw = storyboard.background as unknown;
  const bgObj = bgRaw && typeof bgRaw === "object" ? (bgRaw as { color?: string; pattern?: string }) : null;
  const bgColor = bgObj ? colorOf(bgObj.color, STYLE_COLORS.bg) : typeof bgRaw === "string" ? colorOf(bgRaw, "transparent") : "transparent";
  const bgPattern = bgObj?.pattern ?? "none";
  // bgDrift (G1): geser tekstur titik pelan sepanjang scene; pose akhir (still) = tanpa geser.
  const { durationInFrames: sceneFrames } = useVideoConfig();
  const driftPct = Math.min(10, Math.max(0, Number((bgRaw as { driftPct?: number } | null)?.driftPct ?? 0)));
  const driftProgress = settled ? 0 : Math.min(1, frame / Math.max(1, sceneFrames));
  const drift = driftPct > 0 ? { x: -driftPct * 10.8 * driftProgress, y: -driftPct * 5 * driftProgress } : undefined;
  // transitionOut (G2): fade-out konten di akhir scene (latar tetap supaya sambungan halus).
  const tOut = (storyboard as { transitionOut?: { preset?: string; durationMs?: number } }).transitionOut;
  // Batas beat (boundary) menggantikan transitionOut bawaan storyboard bila ada.
  const outType = boundaryOut ? boundaryOut.type : tOut && tOut.preset === "fade" ? "fade" : "none";
  const outMs = boundaryOut ? boundaryOut.durationMs : tOut?.durationMs ?? 0;
  const outFrames = outType !== "none" ? Math.round((outMs / 1000) * fps) : 0;
  const inType = boundaryIn?.type ?? "none";
  const inFrames = boundaryIn ? Math.round((boundaryIn.durationMs / 1000) * fps) : 0;
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const outP = !settled && outFrames > 0 ? clamp01((frame - (sceneFrames - outFrames)) / outFrames) : 0;
  const inP = !settled && inFrames > 0 ? clamp01(frame / inFrames) : 1;
  let contentOpacity = 1;
  if (outType === "fade") contentOpacity *= 1 - outP;
  if (inType === "fade") contentOpacity *= inP;
  // push: konten geser keluar ke kiri di akhir beat dan masuk dari kanan di awal beat berikutnya
  const pushX = (outType === "push" ? -easeInOut(outP) * 1080 : 0) + (inType === "push" ? (1 - easeInOut(inP)) * 1080 : 0);
  // wipe: batang aksen menyapu menutup layar (exit) lalu membuka (enter); posisi akhir = penuh, sehingga sambungan mulus
  const wipeX = outType === "wipe" && outP > 0 ? (easeInOut(outP) - 1) * 1080 : inType === "wipe" && inP < 1 ? easeInOut(inP) * 1080 : null;
  const voText = String((storyboard as { beat?: { vo?: string } }).beat?.vo ?? "");
  const renderElement = (element: Record<string, unknown>, index: number, pose: ReturnType<typeof elementPose>) => {
        const resolved = (element.resolved ?? { x: (element.position as Record<string, unknown> | undefined)?.x ?? 0, y: (element.position as Record<string, unknown> | undefined)?.y ?? 0, width: (element.size as Record<string, unknown> | undefined)?.width ?? 0, height: (element.size as Record<string, unknown> | undefined)?.height ?? 0 }) as { x: number; y: number; width: number; height: number; rotation?: number; fontSize?: number };
        const type = String(element.type ?? "shape");
        const text = String(element.text ?? element.title ?? element.label ?? "");
        const color = colorOf(element.color, "#111111");
        const accent = Array.isArray(element.accent) ? element.accent.map(String) : [];
        const moved = resolved;
        const common = { id: String(element.id ?? index), resolved: moved, color, opacity: Number(element.opacity ?? 1) };
        if (type === "heading") return <React.Fragment key={String(element.id ?? index)}><StoryboardHeading {...common} text={text} accent={accent} words={pose.words ? { frame, ...pose.words } : null} underline={pose.underline} textAlign={element.textAlign === "center" ? "center" : undefined} /><IntrinsicProbe id={String(element.id ?? index)} token="heading" text={text} width={resolved.width} expectedHeight={resolved.height} fontSize={resolved.fontSize ?? 110} /></React.Fragment>;
        if (type === "caption" && element.variant === "pages") {
          const rp = (resolved as { pages?: Array<{ text: string; tokenIds: string[] }> }).pages ?? [];
          const cfg = (element.pages ?? {}) as { activeWord?: string; keywordTokenId?: string };
          return <StoryboardCaptionPages key={String(element.id ?? index)} {...common} pages={rp} tokenMs={(t) => tokenMs(t)} frame={frame} fps={fps} settled={settled} highlight={cfg.activeWord !== "none"} keywordTokenId={cfg.keywordTokenId} />;
        }
        if (type === "caption") return <React.Fragment key={String(element.id ?? index)}><StoryboardCaption {...common} text={text || voText} accent={accent} pop={pose.wordPop && !settled ? { frame, fps, startsMs: (wordTimings ?? []).map((w) => w.startMs) } : null} /><IntrinsicProbe id={String(element.id ?? index)} token="caption" text={text} width={resolved.width} expectedHeight={resolved.height} fontSize={resolved.fontSize ?? 44} /></React.Fragment>;
        if (type === "card") return <React.Fragment key={String(element.id ?? index)}><StoryboardCard {...common} title={element.title ? String(element.title) : undefined} mono={Array.isArray(element.mono) ? element.mono.map(String) : []} variant={element.variant === "accent" ? "accent" : "default"} bars={Number(element.bars ?? 0)} textAlign={element.textAlign === "center" ? "center" : undefined} /><IntrinsicProbe id={String(element.id ?? index)} token="cardTitle" text={element.title ? String(element.title) : ""} width={Math.max(1, resolved.width - 56)} expectedHeight={resolved.height} fontSize={resolved.fontSize ?? 44} /><IntrinsicProbe id={`${String(element.id ?? index)}-mono`} token="cardMono" text={Array.isArray(element.mono) ? element.mono.map(String).join("\n") : ""} width={Math.max(1, resolved.width - 56)} expectedHeight={resolved.height} fontSize={34} /></React.Fragment>;
        const k = String(element.id ?? index);
        if (type === "screen") {
          const info = (resolved as { screen?: ScreenInfo }).screen;
          if (!info) return null;
          return <StoryboardScreen key={k} {...common} src={assets?.[String(element.assetId)]?.src ?? null} info={info} focus={(Array.isArray(element.focus) ? element.focus : []) as Array<{ regionId: string; at: string; scale?: number }>} callouts={(Array.isArray(element.callouts) ? element.callouts : []) as Array<{ regionId: string; text: string; at: string }>} tokenMs={(t) => tokenMs(t)} frame={frame} fps={fps} settled={settled} />;
        }
        if (type === "barChart") return <StoryboardBarChart key={k} {...common} title={element.title ? String(element.title) : undefined} unit={element.unit ? String(element.unit) : undefined} items={(Array.isArray(element.items) ? element.items : []) as Array<{ label: string; value: number; display?: string; at: string }>} tokenMs={(t) => tokenMs(t)} frame={frame} fps={fps} settled={settled} />;
        if (type === "checklist") return <StoryboardChecklist key={k} {...common} title={element.title ? String(element.title) : undefined} items={(Array.isArray(element.items) ? element.items : []) as Array<{ text: string; at: string }>} tokenMs={(t) => tokenMs(t)} frame={frame} fps={fps} settled={settled} />;
        if (type === "prop") return <StoryboardProp key={k} {...common} kind={String(element.kind ?? "")} text={element.text ? String(element.text) : undefined} label={element.label ? String(element.label) : undefined} tone={element.tone === "bad" || element.tone === "good" ? element.tone : "neutral"} icon={element.icon ? String(element.icon) : undefined} rows={(Array.isArray(element.rows) ? element.rows : []) as Array<{ label: string; value: string }>} messages={(Array.isArray(element.messages) ? element.messages : []) as Array<{ side: "in" | "out"; text: string }>} values={(element.values ?? {}) as Record<string, string>} countFrom={typeof element.countFrom === "number" ? element.countFrom : undefined} parts={pose.parts} frame={frame} fps={fps} />;
        if (type === "hero") return <StoryboardHero key={k} {...common} icon={String(element.icon ?? "")} loop={element.loop === "spin" || element.loop === "bob" || element.loop === "pulse" ? element.loop : "none"} frame={frame} fps={fps} settled={settled} />;
        if (type === "wordLabel") return <StoryboardWordLabel key={k} {...common} words={(Array.isArray(element.words) ? element.words : []) as WordLabelItem[]} tokenMs={(t) => tokenMs(t)} frame={frame} fps={fps} settled={settled} />;
        if (type === "tag") return <StoryboardTag key={k} {...common} text={text} />;
        if (type === "text") return <StoryboardText key={k} {...common} text={text} font={element.font === "mono" ? "mono" : "display"} accent={accent} countProgress={pose.countProgress} textAlign={element.textAlign === "center" ? "center" : undefined} />;
        if (type === "chatWindow") return <StoryboardChatWindow key={k} {...common} title={String(element.title ?? "")} subtitle={element.subtitle ? String(element.subtitle) : undefined} avatarLetter={element.avatarLetter ? String(element.avatarLetter) : undefined} composerPlaceholder={element.composerPlaceholder ? String(element.composerPlaceholder) : undefined} />;
        if (type === "chatBubble") return <StoryboardChatBubble key={k} {...common} color={element.color ? colorOf(element.color) : undefined} side={element.side === "in" ? "in" : "out"} kind={element.kind === "video" ? "video" : "text"} text={element.text ? String(element.text) : undefined} duration={element.duration ? String(element.duration) : undefined} time={element.time ? String(element.time) : undefined} ticks={Boolean(element.ticks)} ticksProgress={pose.parts.ticks ?? null} />;
        if (type === "button") return <StoryboardButton key={k} {...common} sweep={pose.sweep} color={element.color ? colorOf(element.color) : undefined} label={String(element.label ?? "")} variant={element.variant === "pill" ? "pill" : element.variant === "icon" ? "icon" : "primary"} />;
        if (type === "connector") { const pts = (resolved as { points?: Array<{ x: number; y: number }> }).points; return pts ? <StoryboardConnector key={k} id={k} startFrame={pose.startFrame} drawFrames={pose.durFrames} settled={settled} points={pts} color={colorOf(element.color ?? "accent")} widthPx={Number(element.widthPx ?? 6)} /> : null; }
        if (type === "sticker") return <React.Fragment key={String(element.id ?? index)}><StoryboardSticker {...common} text={text} subtext={element.subtext ? String(element.subtext) : undefined} variant={element.variant === "stamp" ? "stamp" : "sticker"} /><IntrinsicProbe id={String(element.id ?? index)} token="sticker" text={text} width={resolved.width} expectedHeight={resolved.height} fontSize={resolved.fontSize ?? 44} /></React.Fragment>;
        return (
          <div key={String(element.id ?? index)} data-storyboard-id={String(element.id ?? index)} style={{ position: "absolute", left: moved.x, top: moved.y, width: moved.width || undefined, height: moved.height || undefined, color, fontFamily: "Inter", fontSize: Number(resolved.fontSize ?? 48), fontWeight: 700, background: type === "shape" ? color : undefined, borderRadius: Number(element.radius ?? 24), display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", transformOrigin: "center center" }}>
            {type !== "shape" ? text : null}
          </div>
        );
  };
  return (
    <AbsoluteFill data-storyboard-canvas="true" style={{ backgroundColor: bgColor }}>
      {bgPattern === "dots" ? (theme.pattern === "grid" ? <GridLines drift={drift} /> : theme.pattern === "dots" ? <DotGrid drift={drift} /> : null) : null}
      <div style={{ position: "absolute", inset: 0, transform: pushX ? `translateX(${pushX}px)` : undefined }}>
      {storyboard.elements.map((element, index) => {
        const pose = elementPose(element, frame, fps, tokenMs, settled);
        const node = renderElement(element, index, pose);
        if (!node) return null;
        const r = (element.resolved ?? {}) as { x?: number; y?: number; width?: number; height?: number };
        const ox = (r.x ?? 0) + (r.width ?? 0) / 2, oy = (r.y ?? 0) + (r.height ?? 0) / 2;
        const isConnector = element.type === "connector";
        const PAD = 28; // ruang bayangan/rotasi agar mask tidak memotong tepi
        const bx = (r.x ?? 0) - PAD, by = (r.y ?? 0) - PAD, bw = (r.width ?? 0) + PAD * 2, bh = (r.height ?? 0) + PAD * 2;
        const clip = pose.reveal != null ? `inset(${by}px ${1080 - (bx + bw)}px ${1920 - (by + bh * pose.reveal)}px ${bx}px)` : undefined;
        const persp = pose.rotX ? `perspective(1400px) rotateX(${pose.rotX}deg) ` : "";
        return (
          <div key={String(element.id ?? index)} style={{ position: "absolute", inset: 0, opacity: pose.opacity * contentOpacity, transformOrigin: `${ox}px ${oy}px`, clipPath: clip, transform: isConnector ? undefined : `${persp}translate(${pose.dx}px, ${pose.dy}px) rotate(${pose.rot}deg) scale(${pose.scale})` }}>
            {node}
          </div>
        );
      })}
      </div>
      {wipeX !== null ? <div style={{ position: "absolute", inset: 0, background: STYLE_COLORS.accent, transform: `translateX(${wipeX}px)`, zIndex: 999 }} /> : null}
    </AbsoluteFill>
  );
};

const IntrinsicProbe: React.FC<{ id: string; token: StoryboardTextToken; text: string; width: number; expectedHeight: number; fontSize: number }> = ({ id, token, text, width, expectedHeight, fontSize }) => (
  <div data-storyboard-probe={id} data-storyboard-text-token={token} data-storyboard-expected-height={expectedHeight} style={{ position: "absolute", left: -10000, top: -10000, width, height: "auto", maxHeight: "none", overflow: "visible", visibility: "hidden", pointerEvents: "none", ...textStyle(token, fontSize) }}>
    {text}
  </div>
);

const Scene: React.FC<{ scene: Timeline["scenes"][number]; brandAccent?: string | null }> = ({ scene, brandAccent }) => {
  const { fps } = useVideoConfig();
  // Durasi SEQUENCE scene (bukan komposisi) — dipakai template & transisi
  // agar animasi akhir scene benar meski komposisi lebih panjang.
  const seqFrames = Math.max(1, Math.round((scene.endSecond - scene.startSecond) * fps));
  const motion = scene.motion ? (
    <MotionSceneContent
      specJson={scene.motion}
      brandAccent={brandAccent}
      wordTimings={scene.wordTimings}
      durationInFrames={seqFrames}
      storyboard={scene.storyboard}
    />
  ) : null;
  // Scene motion: template + transisi; scene lama: latar tema sesuai urutan
  // (ganti suasana deterministik) tanpa isi palsu.
  return (
    <SceneTransition sceneType={scene.motion ? "motion" : scene.sceneType}>
      {motion ?? <AbsoluteFill style={{ backgroundColor: resolveTheme("light", brandAccent).bg }} />}
    </SceneTransition>
  );
};

export const VikeyVideo: React.FC<Timeline> = (timeline) => {
  const { fps } = useVideoConfig();
  const brandAccent = timeline.renderConfig?.palette?.accent ?? null;

  return (
    <AbsoluteFill style={{ backgroundColor: "#0E0F14" }}>
      {timeline.scenes.map((scene) => {
        const from = Math.round(scene.startSecond * fps);
        const durationInFrames = Math.max(1, Math.round((scene.endSecond - scene.startSecond) * fps));
        const hasAudio = /\.(wav|mp3|m4a)$/i.test(scene.voiceOverPath ?? "");
        return (
          <Sequence key={scene.sceneIndex} from={from} durationInFrames={durationInFrames}>
            {hasAudio ? <Audio src={scene.voiceOverPath} /> : null}
            <Scene scene={scene} brandAccent={brandAccent} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
