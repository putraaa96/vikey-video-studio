import type { Element, Storyboard, StyleBible, VoiceAsset } from "./schema.js";
import { barChartHeight, checklistHeight } from "./data-layout.js";
import { frameGeometry } from "./camera.js";
import { buildCaptionPages, CAPTION_BAND, PAGE_FONT_SIZE, PAGE_PADDING_X } from "./caption-pages.js";
import { PROP_FIXED_WIDTH, propHeight } from "./props.js";

/** Konteks opsional resolver: token VO (caption pages) dan sumber alignment (sorotan per kata). */
export type ScreenAssetInfo = { width: number; height: number; regions: Array<{ id: string; label: string; x: number; y: number; w: number; h: number }> };
export type ResolveContext = {
  voice?: Pick<VoiceAsset, "tokens">;
  alignmentSource?: "whisper" | "heuristic";
  /** metadata aset layar (id → ukuran + region) untuk elemen `screen` */
  assets?: Record<string, ScreenAssetInfo>;
};

export type Rect = { x: number; y: number; width: number; height: number; rotation?: number };
export type TextMetrics = (input: { text: string; font: string; fontSize: number; maxWidth: number }) => { width: number; height: number; lines: number };
export type ResolverError = { code: string; elementId?: string; details?: Record<string, unknown> };
export type ResolverFix = { code: string; elementId: string; details: Record<string, unknown> };
export type PlacementTrace = { elementId: string; zone?: string; anchor?: string; relation?: string; yStart: number; height: number; gap: number; available?: number };
export type ResolveResult = { ok: true; storyboard: Storyboard; fixes: ResolverFix[]; trace: PlacementTrace[] } | { ok: false; errors: ResolverError[]; fixes: ResolverFix[]; trace: PlacementTrace[] };

const textTypes = new Set(["heading", "caption", "text", "tag"]);

function deps(el: Element): string[] {
  const out: string[] = [];
  if ("parentId" in el && el.parentId) out.push(el.parentId);
  if ("layout" in el) {
    if (el.layout.below) out.push(el.layout.below);
    if (el.layout.rightOf) out.push(el.layout.rightOf);
  }
  if (el.type === "connector") out.push(el.from.id, el.to.id);
  return out;
}

export function dependencyOrder(elements: Element[]): { order: Element[]; errors: ResolverError[] } {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const state = new Map<string, 0 | 1 | 2>();
  const order: Element[] = [];
  const errors: ResolverError[] = [];
  const visit = (id: string, path: string[]) => {
    const s = state.get(id) ?? 0;
    if (s === 2) return;
    if (s === 1) {
      errors.push({ code: "DEPENDENCY_CYCLE", details: { ids: [...path, id] } });
      return;
    }
    const el = byId.get(id);
    if (!el) {
      errors.push({ code: "DEPENDENCY_CONFLICT", details: { id } });
      return;
    }
    state.set(id, 1);
    for (const dep of deps(el)) visit(dep, [...path, id]);
    state.set(id, 2);
    order.push(el);
  };
  for (const el of elements) visit(el.id, []);
  return { order, errors };
}

function zoneRange(zone: string, bible: StyleBible, height: number): { y: number; h: number } {
  const declared = bible.zones?.[zone as keyof NonNullable<StyleBible["zones"]>];
  if (declared) return { y: declared.y, h: declared.height };
  const top = bible.safe.top;
  const bottom = height - bible.safe.bottom;
  const usable = bottom - top;
  if (zone === "upper") return { y: top, h: usable * 0.28 };
  if (zone === "lower") return { y: top + usable * 0.68, h: usable * 0.32 };
  if (zone === "full") return { y: top, h: usable };
  return { y: top + usable * 0.28, h: usable * 0.40 };
}

function textOf(el: Element): string | undefined {
  if ("text" in el && typeof el.text === "string") return el.text;
  return undefined;
}

function baseWidth(el: Element, bible: StyleBible, canvasWidth: number): number {
  const pct = "layout" in el ? (el.layout.widthPct ?? 100) : 100;
  return Math.round((canvasWidth - bible.safe.left - bible.safe.right) * pct / 100);
}

function anchorRect(el: Element, rects: Map<string, Rect>): Rect | undefined {
  if (!("layout" in el)) return undefined;
  const ref = el.layout.below ?? el.layout.rightOf;
  return ref ? rects.get(ref) : undefined;
}

/** Elemen `screen`: bingkai perangkat mengikuti rasio aset; tinggi dibatasi agar tidak menimpa band/caption. */
function resolveScreen(el: Extract<Element, { type: "screen" }>, rects: Map<string, Rect>, bible: StyleBible, errors: ResolverError[], trace: PlacementTrace[], width: number, height: number, ctx: ResolveContext): void {
  const asset = ctx.assets?.[el.assetId];
  if (!asset) { errors.push({ code: "ASSET_NOT_FOUND", elementId: el.id, details: { assetId: el.assetId } }); return; }
  const used = new Set([...el.focus.map((f) => f.regionId), ...el.callouts.map((c) => c.regionId)]);
  const regions = [];
  for (const id of used) {
    const r = asset.regions.find((x) => x.id === id);
    if (!r) { errors.push({ code: "REGION_NOT_FOUND", elementId: el.id, details: { assetId: el.assetId, regionId: id } }); return; }
    regions.push(r);
  }
  const spacing = bible.spacing ?? { belowPx: 60 };
  const anchor = el.layout.below ? rects.get(el.layout.below) : undefined;
  const range = zoneRange(el.layout.zone ?? "upper", bible, height);
  const y = anchor ? anchor.y + anchor.height + spacing.belowPx : range.y;
  const availW = Math.round(((width - bible.safe.left - bible.safe.right) * (el.layout.widthPct ?? 100)) / 100);
  // dasar konten dijaga ≤ 1250 (band caption pages mulai 1330; caption bar 130-200 px + jarak 80 di bawah anchor harus muat di 1540)
  const maxH = Math.max(320, 1250 - y);
  const g = frameGeometry(el.device, availW, { w: asset.width, h: asset.height }, maxH);
  const x = el.layout.align === "left" ? bible.safe.left : el.layout.align === "right" ? width - bible.safe.right - g.width : Math.round((width - g.width) / 2);
  const rect: Rect = { x, y: Math.round(y), width: g.width, height: g.height, rotation: 0 };
  rects.set(el.id, rect);
  (el as { resolved?: unknown }).resolved = {
    ...rect,
    screen: { assetWidth: asset.width, assetHeight: asset.height, device: el.device, inner: g.inner, regions },
  };
  trace.push({ elementId: el.id, zone: el.layout.zone, anchor: el.layout.below, relation: anchor ? "below" : "zone", yStart: rect.y, height: rect.height, gap: anchor ? spacing.belowPx : 0, available: maxH });
}

/** Caption "pages": band tetap + halaman dari token VO beat. Mengembalikan false bila gagal. */
function resolveCaptionPages(el: Extract<Element, { type: "caption" }>, rects: Map<string, Rect>, bible: StyleBible, metrics: TextMetrics, fixes: ResolverFix[], errors: ResolverError[], trace: PlacementTrace[], width: number, sb: Storyboard, ctx: ResolveContext): void {
  const voice = ctx.voice;
  if (!voice) { errors.push({ code: "PAGES_REQUIRE_VOICE", elementId: el.id }); return; }
  const first = Number(sb.beat.startTokenId.split(":t")[1]);
  const last = Number(sb.beat.endTokenId.split(":t")[1]);
  const tokens = voice.tokens.filter((t) => t.index >= first && t.index <= last).map((t) => ({ tokenId: t.tokenId, text: t.text, startMs: t.startMs, endMs: t.endMs }));
  if (!tokens.length) { errors.push({ code: "PAGES_NO_TOKENS", elementId: el.id }); return; }
  const cfg = el.pages ?? { maxWords: 4, maxLines: 2, activeWord: "highlight" as const };
  const displayFont = bible.fonts.display?.family ?? "sans-serif";
  const fontSize = PAGE_FONT_SIZE;
  const rectWidth = width - bible.safe.left - bible.safe.right;
  const measure = (text: string) => ({ lines: metrics({ text, font: displayFont, fontSize, maxWidth: rectWidth - 2 * PAGE_PADDING_X }).lines });
  const pages = buildCaptionPages(tokens, { maxWords: cfg.maxWords, maxLines: cfg.maxLines, measure });
  const over = pages.find((p) => p.lines > cfg.maxLines);
  if (over) { errors.push({ code: "PAGES_TEXT_TOO_LONG", elementId: el.id, details: { text: over.text, lines: over.lines } }); return; }
  // Sorotan per kata menuntut alignment akurat: heuristik → halaman saja.
  if (ctx.alignmentSource === "heuristic" && cfg.activeWord === "highlight") {
    el.pages = { ...cfg, activeWord: "none" };
    fixes.push({ code: "PAGES_HIGHLIGHT_DISABLED_HEURISTIC", elementId: el.id, details: {} });
  }
  const rect: Rect = { x: bible.safe.left, y: CAPTION_BAND.y, width: rectWidth, height: CAPTION_BAND.height, rotation: 0 };
  rects.set(el.id, rect);
  (el as { resolved?: unknown }).resolved = { ...rect, fontSize, fontSizeAuthored: fontSize, pages };
  trace.push({ elementId: el.id, zone: "caption-band", relation: "band", yStart: rect.y, height: rect.height, gap: 0 });
}

function resolveElement(el: Element, rects: Map<string, Rect>, bible: StyleBible, metrics: TextMetrics, fixes: ResolverFix[], errors: ResolverError[], trace: PlacementTrace[], width: number, height: number, beatVo: string, comparisonCards: Set<string>, cardIds: Set<string>, stickerIds: Set<string>, sb: Storyboard, ctx: ResolveContext): void {
  const detached = "layoutDetached" in el && el.layoutDetached;
  if (detached) {
    if (!el.resolved) errors.push({ code: "DETACHED_WITHOUT_RESOLVED", elementId: el.id });
    else { rects.set(el.id, el.resolved as Rect); trace.push({ elementId: el.id, anchor: "detached", yStart: el.resolved.y, height: el.resolved.height, gap: 0 }); }
    return;
  }
  if (el.type === "connector") return;
  if (el.type === "screen") { resolveScreen(el, rects, bible, errors, trace, width, height, ctx); return; }
  if (el.type === "caption" && el.variant === "pages") { resolveCaptionPages(el, rects, bible, metrics, fixes, errors, trace, width, sb, ctx); return; }
  const layout = "layout" in el ? el.layout : undefined;
  const range = zoneRange(layout?.zone ?? "full", bible, height);
  let w = baseWidth(el, bible, width);
  const parent = "parentId" in el && el.parentId ? rects.get(el.parentId) : undefined;
  const anchor = anchorRect(el, rects);
  const spacing = bible.spacing ?? { belowPx: 60, rightOfPx: 36, captionAfterAnchorPx: 80, captionAfterAnchorMinPx: 64, parentPaddingPx: 24, cardInnerPaddingPx: 28 };
  const isCaption = el.type === "caption";
  let gap = layout?.below ? (isCaption ? spacing.captionAfterAnchorPx : spacing.belowPx) : layout?.rightOf ? spacing.rightOfPx : 0;
  if (layout?.below && el.type === "chatWindow") gap = 50;
  if (layout?.below && isCaption && stickerIds.has(layout.below)) gap = 110;
  if (layout?.below && el.type === "card" && comparisonCards.has(el.id)) gap = 80;
  else if (layout?.below && el.type === "card" && cardIds.has(layout.below)) gap = 90;
  if (layout?.below && layout.gapPx !== undefined) gap = layout.gapPx;
  const displayFont = bible.fonts.display?.family ?? "sans-serif";
  const hasWidthPct = typeof layout?.widthPct === "number";
  if (el.type === "chatBubble" && !hasWidthPct) w = 460;
  if (el.type === "button" && !hasWidthPct) {
    const variant = "variant" in el ? el.variant : "primary";
    // pill & icon tetap ukuran golden; tombol primary mengikuti lebar label.
    w = variant === "pill" ? 300 : variant === "icon" ? 96 : Math.min(width - bible.safe.left - bible.safe.right, Math.max(260, Math.round(metrics({ text: el.label, font: displayFont, fontSize: 38, maxWidth: 10000 }).width) + 120));
  }
  if (el.type === "sticker") w = 480;
  if (el.type === "hero") w = el.sizePx;
  if (el.type === "prop" && PROP_FIXED_WIDTH[el.kind]) w = PROP_FIXED_WIDTH[el.kind]!;
  if (el.type === "tag") w = 260;
  let x = bible.safe.left;
  let y = range.y;
  let availableWidth = w;
  if (parent) { x = parent.x + spacing.parentPaddingPx; y = parent.y + spacing.parentPaddingPx; availableWidth = w; }
  if (anchor && layout?.below) y = anchor.y + anchor.height + gap;
  if (anchor && layout?.rightOf) x = anchor.x + anchor.width + gap;
  if (anchor && layout?.rightOf) y = anchor.y;
  if (layout?.insetX && !layout.rightOf && layout.align === "left") x += layout.insetX;
  if (layout?.align === "center") x = Math.round((width - availableWidth) / 2);
  if (layout?.align === "right") x = width - bible.safe.right - availableWidth;
  if (parent && layout?.align === "right") x = parent.x + parent.width - availableWidth - 34;
  // zona atas di dalam jendela chat berada DI BAWAH header (112px), bukan menimpanya.
  if (parent && layout?.zone === "upper" && (el.type === "chatBubble" || el.type === "button")) y = parent.y + 136;
  if (parent && layout?.zone === "middle") y = parent.y + 180;
  if (parent && layout?.zone === "lower") y = parent.y + 670;
  // tombol primary di dalam jendela chat berada DI ATAS composer (120px), bukan menimpanya.
  if (parent && layout?.zone === "lower" && el.type === "button" && "variant" in el && el.variant === "primary") y = parent.y + parent.height - 120 - 96 - 24;
  if (parent && el.type === "button" && "variant" in el && el.variant === "pill") { x = parent.x + 36; y = parent.y + 90; }
  let finalWidth = availableWidth;
  let resolvedFontSize: number | undefined = "fontSize" in el ? el.fontSize : undefined;
  let finalHeight = el.type === "chatWindow" ? 780 : el.type === "chatBubble" ? (el.kind === "video" || !el.text ? 330 : Math.max(120, Math.round(metrics({ text: el.text, font: displayFont, fontSize: 38, maxWidth: Math.max(1, w - 56) }).height) + 56 + (el.time ? 36 : 0))) : el.type === "card" ? (comparisonCards.has(el.id) ? 420 : (("mono" in el && el.mono.length > 1) ? 280 : ("mono" in el && el.mono.length === 1) ? 170 : 190)) : el.type === "button" ? ("variant" in el && el.variant === "pill" ? 72 : 96) : el.type === "barChart" ? barChartHeight(el.items.length, Boolean(el.title)) : el.type === "checklist" ? checklistHeight(el.items.length, Boolean(el.title)) : el.type === "sticker" ? 190 : el.type === "hero" ? el.sizePx : el.type === "wordLabel" ? 64 : el.type === "tag" ? 44 : Math.max(48, Math.round(range.h * 0.65));
  // benda scene: tinggi dari tabel ukuran (props.ts); teksnya digambar komponen di dalam kotak tetap
  if (el.type === "prop") finalHeight = propHeight(el);
  const text = el.type === "caption" ? beatVo : el.type === "prop" ? undefined : textOf(el);
  if (text && textTypes.has(el.type)) {
    const requested = "fontSize" in el && typeof el.fontSize === "number" ? el.fontSize : 44;
    const font = "font" in el && el.font === "mono" ? bible.fonts.mono?.family ?? "monospace" : bible.fonts.display?.family ?? "sans-serif";
    let fontSize = requested;
    let measured = metrics({ text, font, fontSize, maxWidth: finalWidth - 32 });
    // Satu kata lebih lebar dari kotak tak bisa dipecah baris -> meluber/terpotong.
    // maxWidth besar = lebar kata terpanjang apa adanya (tanpa clamp).
    const widestWord = (size: number) => Math.max(0, ...text.split(/\s+/).filter(Boolean).map((w) => metrics({ text: w, font, fontSize: size, maxWidth: 100000 }).width));
    const tooWide = (size: number) => el.type === "heading" && widestWord(size) > finalWidth - 34;
    while ((measured.height > range.h || tooWide(fontSize)) && fontSize > bible.rules.minContentFontPx) {
      fontSize -= 2;
      measured = metrics({ text, font, fontSize, maxWidth: finalWidth - 32 });
    }
    resolvedFontSize = fontSize;
    if (fontSize !== requested) fixes.push({ code: "FONT_SIZE_REDUCED", elementId: el.id, details: { from: requested, to: fontSize } });
    if (measured.height > range.h) errors.push({ code: "TEXT_TOO_LONG", elementId: el.id, details: { minFontReached: fontSize } });
    finalHeight = el.type === "heading" ? (measured.lines === 1 ? 130 : measured.lines === 2 ? 225 : 225 + (measured.lines - 2) * 105) : el.type === "caption" ? Math.max(130, measured.height + 8) : el.type === "tag" ? 44 : Math.max(48, measured.height + 32);
  }
  if (el.type === "tag" && layout?.zone === "lower") y = height - 90;
  const r = { x: Math.round(x), y: Math.round(y), width: Math.round(finalWidth), height: Math.round(finalHeight), rotation: (layout?.tiltDeg ?? 0), ...(text ? { fontSize: "fontSize" in el ? resolvedFontSize : undefined, fontSizeAuthored: "fontSize" in el ? el.fontSize : undefined, lineCount: Math.max(1, Math.round(finalHeight / Math.max(1, ("fontSize" in el ? el.fontSize : 44) * 1.2))), textWidth: finalWidth, textHeight: finalHeight } : {}) };
  const anchorId = layout?.below ?? layout?.rightOf;
  trace.push({ elementId: el.id, zone: layout?.zone, anchor: anchorId, relation: layout?.below ? "below" : layout?.rightOf ? "rightOf" : "zone", yStart: r.y, height: r.height, gap, available: range.h });
  rects.set(el.id, r);
}

function resolveConnectors(elements: Element[], rects: Map<string, Rect>, errors: ResolverError[]): void {
  for (const el of elements) {
    if (el.type !== "connector") continue;
    const from = rects.get(el.from.id), to = rects.get(el.to.id);
    if (!from || !to) { errors.push({ code: "CONNECTOR_UNROUTABLE", elementId: el.id }); continue; }
    const point = (r: Rect, a: string) => a === "top" ? { x: r.x + r.width / 2, y: r.y } : a === "bottom" ? { x: r.x + r.width / 2, y: r.y + r.height } : a === "left" ? { x: r.x, y: r.y + r.height / 2 } : a === "right" ? { x: r.x + r.width, y: r.y + r.height / 2 } : { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    const a = point(from, el.from.anchor), b = point(to, el.to.anchor);
    const points = el.shape === "straight" ? [a, b] : [a, { x: b.x, y: a.y }, b];
    rects.set(el.id, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) });
    (el as any).resolved = { x: Math.round(rects.get(el.id)!.x), y: Math.round(rects.get(el.id)!.y), width: Math.max(1, Math.round(rects.get(el.id)!.width)), height: Math.max(1, Math.round(rects.get(el.id)!.height)), points };
  }
}

export function resolveStoryboard(input: Storyboard, bible: StyleBible, metrics: TextMetrics, ctx: ResolveContext = {}): ResolveResult {
  const cloned = structuredClone(input) as Storyboard;
  const fixes: ResolverFix[] = [];
  const errors: ResolverError[] = [];
  const trace: PlacementTrace[] = [];
  const { order, errors: dependencyErrors } = dependencyOrder(cloned.elements);
  errors.push(...dependencyErrors);
  const rects = new Map<string, Rect>();
  const comparisonCards = new Set<string>();
  const cardIds = new Set(order.filter((el) => el.type === "card").map((el) => el.id));
  const stickerIds = new Set(order.filter((el) => el.type === "sticker").map((el) => el.id));
  for (const el of order) if ("layout" in el && el.layout.rightOf) { comparisonCards.add(el.id); comparisonCards.add(el.layout.rightOf); }
  for (const el of order) resolveElement(el, rects, bible, metrics, fixes, errors, trace, cloned.canvas.width, cloned.canvas.height, cloned.beat.vo, comparisonCards, cardIds, stickerIds, cloned, ctx);
  resolveConnectors(order, rects, errors);
  for (const el of cloned.elements) {
    const r = rects.get(el.id);
    const isPages = (el.type === "caption" && el.variant === "pages") || el.type === "screen";
    if (r && !isPages && !("layoutDetached" in el && el.layoutDetached) && el.type !== "connector") (el as any).resolved = r;
    if (r && el.role === "content" && (r.x < bible.safe.left || r.x + r.width > cloned.canvas.width - bible.safe.right || r.y < bible.safe.top || r.y + r.height > cloned.canvas.height - bible.safe.bottom)) {
      const limit = cloned.canvas.height - bible.safe.bottom;
      errors.push({ code: "SAFE_AREA_OVERFLOW", elementId: el.id, details: { zone: "layout" in el ? el.layout.zone : undefined, needed: r.y + r.height, available: limit, overflowPx: Math.max(0, r.y + r.height - limit), resolved: r } });
    }
  }
  // moveTo: geseran horizontal dari posisi diam pelaku ke tengah tempat tujuan (tetap di barisnya)
  for (const el of cloned.elements) {
    if (el.type !== "prop" || !el.travelTo || !el.resolved) continue;
    const to = rects.get(el.travelTo);
    if (!to) { errors.push({ code: "TRAVEL_TARGET_NOT_FOUND", elementId: el.id, details: { travelTo: el.travelTo } }); continue; }
    const s = el.resolved;
    el.resolved = { ...s, travel: { dx: Math.round(to.x + to.width / 2 - (s.x + s.width / 2)), dy: 0 } };
  }
  return errors.length ? { ok: false, errors, fixes, trace } : { ok: true, storyboard: cloned, fixes, trace };
}
