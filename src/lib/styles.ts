import { getPageGeometry } from "./page";
import { cleanElements } from "./layers";

/* The template builder saves header / footer / watermark in its own shape.
   Translate to what the preview and exporters read; also fixes saved templates. */
export function normalizeStyles(source: any) {
  const st = JSON.parse(JSON.stringify(source));
  const { header, footer, watermark } = st;
  if (st.elements) st.elements = cleanElements(st.elements);
  if (watermark?.text && watermark.enabled === undefined) watermark.enabled = true;
  if (header && header.enabled === undefined && (header.text || header.logoUrl)) {
    Object.assign(header, { enabled: true, leftText: header.text || "", rightText: "", showRule: Boolean(header.borderBottom) });
  }
  if (footer && footer.enabled === undefined && (footer.text || footer.bannerColor)) {
    Object.assign(footer, { enabled: true, leftText: footer.text || "", rightText: "" });
  }
  return st;
}

/* Compact mode: the same design with tighter margins, type and spacing, so a
   document takes fewer pages. Preview and every export read the result. */
export const COMPACT = { space: 0.5, image: 0.7 };

export function compactStyles(source: any) {
  const st = JSON.parse(JSON.stringify(source));
  const margin = getPageGeometry(st.page.margin || "normal");
  st.page.compact = true;
  // a designed page keeps its margins, or the text would run into what was placed
  if (!st.elements?.length) st.page.margin = {
    top: Math.min(margin.marginTop, 48), bottom: Math.min(margin.marginBottom, 48),
    left: Math.min(margin.marginLeft, 52), right: Math.min(margin.marginRight, 52),
  };
  st.page.fontSize = Math.max(8.5, Math.round(st.page.fontSize * 1.8) / 2); // ×0.9, to half a point
  st.page.lineHeight = Math.min(st.page.lineHeight || 1.5, 1.3);
  if (st.title) st.title.fontSize = Math.round(st.title.fontSize * 0.75);
  if (st.heading) st.heading.fontSize = Math.round(st.heading.fontSize * 0.85);
  return st;
}

/* Halves vertical margins and caps pictures in the preview's inline styles. */
export const compactHtml = (html: string) =>
  html
    .replace(/(margin(?:-top|-bottom)?:)([^;"]+)/g, (_, prop, value) =>
      prop + value.replace(/(\d+(?:\.\d+)?)pt/g, (__: string, n: string) => `${Number(n) * COMPACT.space}pt`))
    .replace(/max-height:220px/g, "max-height:150px")
    .replace(/max-height:480px/g, "max-height:330px")
    .replace(/max-height: 360px/g, "max-height: 250px")
    .replace(/min-height:180px/g, "min-height:0");
