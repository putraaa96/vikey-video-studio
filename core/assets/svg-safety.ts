/**
 * Pemeriksaan keamanan SVG unggahan. SVG yang dibuka langsung di peramban (mis. /assets/:id/file)
 * dapat menjalankan skrip; SVG juga bisa menarik sumber luar. Kebijakan: TOLAK (bukan "perbaiki
 * diam-diam") bila memuat elemen/atribut aktif atau referensi luar, supaya pengguna tahu.
 * Gambar raster di dalam SVG lewat data:image/... tetap diizinkan (hasil ekspor Figma/Canva).
 */
export function svgSafetyIssues(svg: string): string[] {
  const s = svg.replace(/<!--[\s\S]*?-->/g, "");
  const issues: string[] = [];
  if (!/<svg[\s>]/i.test(s)) issues.push("bukan dokumen SVG (tidak ada elemen <svg>)");
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) issues.push("DOCTYPE/ENTITY tidak diizinkan");
  const bad = s.match(/<\s*(script|foreignObject|iframe|embed|object|audio|video|canvas|link|meta|animate|set)\b/i);
  if (bad) issues.push(`elemen <${bad[1]}> tidak diizinkan`);
  if (/\son[a-z]+\s*=/i.test(s)) issues.push("atribut event (onload/onclick/…) tidak diizinkan");
  if (/javascript\s*:/i.test(s)) issues.push("URL javascript: tidak diizinkan");
  for (const m of s.matchAll(/\b(?:xlink:)?href\s*=\s*["']\s*([^"']*)["']/gi)) {
    const v = m[1].trim();
    if (!(v.startsWith("#") || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v))) { issues.push(`href ke sumber luar tidak diizinkan: ${v.slice(0, 40)}`); break; }
  }
  for (const m of s.matchAll(/url\(\s*["']?\s*([^)"']*)/gi)) {
    const v = m[1].trim();
    if (!(v.startsWith("#") || /^data:image\//i.test(v))) { issues.push(`url(${v.slice(0, 30)}) ke sumber luar tidak diizinkan`); break; }
  }
  if (/@import/i.test(s)) issues.push("@import CSS tidak diizinkan");
  return issues;
}
