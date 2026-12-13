import React from "react";
import type { BaseProps } from "./types";
import { STYLE_COLORS as C } from "../../../core/storyboard/tokens";
import { HERO_ICONS, HERO_ICON_VIEWBOX, isHeroIconId } from "../../../core/storyboard/hero-icons";

export type HeroLoop = "none" | "spin" | "bob" | "pulse";

/** Gerak kecil berulang (hanya transform; fungsi murni dari frame — deterministik).
 * `settled` (still/thumbnail) = pose diam. */
export function heroLoopTransform(loop: HeroLoop, frame: number, fps: number, settled: boolean): string | undefined {
  if (settled || loop === "none") return undefined;
  const t = frame / fps;
  if (loop === "spin") return `rotate(${((t / 1.4) % 1) * 360}deg)`;
  if (loop === "bob") return `translateY(${Math.sin((t / 1.8) * Math.PI * 2) * 10}px)`;
  return `scale(${1 + 0.05 * Math.sin((t / 1.4) * Math.PI * 2)})`;
}

/** Ikon hero: SVG inline (tanpa fetch, deterministik). Isi SVG berasal dari modul vendor yang
 * sudah lolos allowlist (hanya path/circle/rect/…), fill=currentColor. */
export const StoryboardHero: React.FC<BaseProps & { icon: string; loop?: HeroLoop; frame?: number; fps?: number; settled?: boolean }> = ({ id, resolved, icon, color = C.ink, opacity = 1, loop = "none", frame = 0, fps = 30, settled = false }) => {
  if (!isHeroIconId(icon)) return null;
  return (
    <div data-storyboard-id={id} style={{ position: "absolute", left: resolved.x, top: resolved.y, width: resolved.width, height: resolved.height, color, opacity, transform: `rotate(${resolved.rotation ?? 0}deg)` }}>
      <div style={{ width: "100%", height: "100%", transformOrigin: "center center", transform: heroLoopTransform(loop, frame, fps, settled) }}>
        <svg viewBox={HERO_ICON_VIEWBOX} width="100%" height="100%" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: HERO_ICONS[icon] }} />
      </div>
    </div>
  );
};
