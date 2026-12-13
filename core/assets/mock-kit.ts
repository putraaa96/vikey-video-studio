/**
 * Perkakas kecil untuk menyusun mock UI SVG (data dummy). Semua teks ditulis kode → selalu benar,
 * tajam di zoom berapa pun, tanpa logo/merek, tanpa data nyata.
 */
export const FONT = `font-family="Inter, Arial, sans-serif"`;

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type TextOpts = { size?: number; weight?: number | string; fill?: string; anchor?: "start" | "middle" | "end"; opacity?: number };
export const t = (x: number, y: number, s: string, o: TextOpts = {}) =>
  `<text x="${x}" y="${y}" ${FONT} font-size="${o.size ?? 20}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? "#1c1e21"}" text-anchor="${o.anchor ?? "start"}"${o.opacity !== undefined ? ` opacity="${o.opacity}"` : ""}>${esc(s)}</text>`;

type RectOpts = { rx?: number; stroke?: string; sw?: number; opacity?: number };
export const r = (x: number, y: number, w: number, h: number, fill: string, o: RectOpts = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${o.rx ? ` rx="${o.rx}"` : ""}${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 2}"` : ""}${o.opacity !== undefined ? ` opacity="${o.opacity}"` : ""}/>`;

export const line = (x1: number, y1: number, x2: number, y2: number, stroke = "#dadde1", sw = 2) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}"/>`;

export const circle = (cx: number, cy: number, rad: number, fill: string, o: { stroke?: string; sw?: number } = {}) =>
  `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${fill}"${o.stroke ? ` stroke="${o.stroke}" stroke-width="${o.sw ?? 2}"` : ""}/>`;

export const btn = (x: number, y: number, w: number, h: number, label: string, fill: string, color = "#fff", size = 20, rx = 8) =>
  r(x, y, w, h, fill, { rx }) + t(x + w / 2, y + h / 2 + size * 0.35, label, { size, weight: 700, fill: color, anchor: "middle" });

export const input = (x: number, y: number, w: number, h: number, value: string, o: { size?: number; placeholder?: boolean; caret?: boolean } = {}) =>
  r(x, y, w, h, "#fff", { rx: 8, stroke: "#ccd0d5", sw: 2 }) +
  t(x + 16, y + h / 2 + (o.size ?? 20) * 0.35, value, { size: o.size ?? 20, fill: o.placeholder ? "#8a8d91" : "#1c1e21" }) +
  (o.caret ? `<path d="M${x + w - 34} ${y + h / 2 - 4} l8 9 l8 -9" fill="none" stroke="#4b4f56" stroke-width="3"/>` : "");

export const radio = (cx: number, cy: number, on: boolean, color = "#1877f2") =>
  circle(cx, cy, 11, "#fff", { stroke: on ? color : "#9aa0a6", sw: 2.5 }) + (on ? circle(cx, cy, 5.5, color) : "");

export const chip = (x: number, y: number, label: string, o: { fill?: string; color?: string; size?: number } = {}) => {
  const size = o.size ?? 17;
  const w = Math.round(label.length * size * 0.56 + 28);
  const h = size + 18;
  return r(x, y, w, h, o.fill ?? "#e7f3ff", { rx: h / 2 }) + t(x + 14, y + h / 2 + size * 0.35, label, { size, fill: o.color ?? "#1c1e21" });
};

export const doc = (w: number, h: number, bg: string, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${r(0, 0, w, h, bg)}${inner}</svg>`;

/** Gambar produk placeholder: kotak berwarna + bentuk kantong sederhana. */
export const pouch = (x: number, y: number, w: number, h: number, c1: string, c2: string) =>
  r(x, y, w, h, c1, { rx: 8 }) + r(x + w * 0.18, y + h * 0.22, w * 0.64, h * 0.56, c2, { rx: 6 }) + r(x + w * 0.28, y + h * 0.36, w * 0.44, h * 0.14, "#ffffff", { rx: 3, opacity: 0.75 });
