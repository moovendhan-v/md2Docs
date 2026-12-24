/* Static things a template places on the page: logos, text, boxes and lines at
   exact positions, in px on a 794×1123 A4 sheet. One HTML renderer serves the
   designer, the preview and every export. */

export type ElementType = "text" | "image" | "box" | "line";

export interface PageElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  pages: "all" | "first" | "rest";
  opacity: number;
  rotate: number;
  text: string;
  fontSize: number;
  fontFamily: string;
  color: string;
  bold: boolean;
  italic: boolean;
  align: "left" | "center" | "right";
  src: string;
  fill: string;
  borderColor: string;
  borderWidth: number;
  borderStyle: "solid" | "dashed" | "dotted" | "double";
  radius: number;
  watermark: boolean;
}

const DEFAULTS: Omit<PageElement, "id" | "type"> = {
  x: 40, y: 40, w: 200, h: 40, pages: "all", opacity: 1, rotate: 0,
  text: "", fontSize: 12, fontFamily: "", color: "#1f2937", bold: false, italic: false, align: "left",
  src: "", fill: "", borderColor: "#0f3460", borderWidth: 0, borderStyle: "solid", radius: 0, watermark: false,
};

const PRESETS: Record<ElementType, Partial<PageElement>> = {
  text: { text: "Your text", w: 220, h: 24 },
  image: { w: 140, h: 60 },
  box: { x: 24, y: 24, w: 746, h: 1075, borderWidth: 2 },
  line: { x: 83, y: 70, w: 628, h: 2, fill: "#0f3460" },
};

export const newElement = (type: ElementType, patch: Partial<PageElement> = {}): PageElement => ({
  ...DEFAULTS, ...PRESETS[type], ...patch, type, id: patch.id || `el-${Math.random().toString(36).slice(2, 9)}`,
});

/* Templates arrive from files and links, and end up in style="…", so every
   value is checked. Pictures must be embedded: no remote addresses. */
export function cleanElements(input: unknown): PageElement[] {
  if (!Array.isArray(input)) return [];
  const num = (v: unknown, fallback: number, min: number, max: number) =>
    Number.isFinite(Number(v)) && v !== "" && v !== null ? Math.min(max, Math.max(min, Number(v))) : fallback;
  const color = (v: unknown, fallback: string) =>
    typeof v === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i.test(v) ? v : fallback;
  const pick = <T extends string>(v: unknown, options: T[]) => (options.includes(v as T) ? (v as T) : options[0]);

  return input.slice(0, 100).flatMap((raw: any) => {
    if (!raw || !["text", "image", "box", "line"].includes(raw.type)) return [];
    const base = newElement(raw.type, { id: String(raw.id || "").replace(/[^\w-]/g, "") || undefined });
    return [{
      ...base,
      x: num(raw.x, base.x, -794, 1588),
      y: num(raw.y, base.y, -1123, 2246),
      w: num(raw.w, base.w, 1, 1588),
      h: num(raw.h, base.h, 1, 2246),
      pages: pick(raw.pages, ["all", "first", "rest"]),
      opacity: num(raw.opacity, 1, 0, 1),
      rotate: num(raw.rotate, 0, -360, 360),
      text: typeof raw.text === "string" ? raw.text.slice(0, 2000) : base.text,
      fontSize: num(raw.fontSize, base.fontSize, 4, 200),
      fontFamily: String(raw.fontFamily || "").replace(/[^\w ,'-]/g, ""),
      color: color(raw.color, base.color),
      bold: Boolean(raw.bold),
      italic: Boolean(raw.italic),
      align: pick(raw.align, ["left", "center", "right"]),
      src: /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,][^"'<>\s]*$/i.test(raw.src || "") ? raw.src : "",
      fill: color(raw.fill, base.fill),
      borderColor: color(raw.borderColor, base.borderColor),
      borderWidth: num(raw.borderWidth, base.borderWidth, 0, 60),
      borderStyle: pick(raw.borderStyle, ["solid", "dashed", "dotted", "double"]),
      radius: num(raw.radius, 0, 0, 600),
      // templates saved by 0.5.0 didn't mark their watermarks
      watermark: raw.type === "text" && (Boolean(raw.watermark) || (Number(raw.rotate) === -35 && Number(raw.opacity) < 0.5)),
    }];
  });
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Is this element on the page? `page` counts from 0, not counting a cover. */
export const onPage = (el: PageElement, page: number) =>
  el.pages === "all" || (el.pages === "first" ? page === 0 : page > 0);

/* What goes inside an element's positioned box. */
export function elementBody(el: PageElement, meta: { title?: string; date?: string } = {}) {
  if (el.type === "image") {
    return el.src
      ? `<img src="${el.src}" alt="" style="display:block;width:100%;height:100%;" />`
      : "";
  }
  if (el.type === "text") {
    const text = el.text.replace(/{{title}}/gi, meta.title || "").replace(/{{date}}/gi, meta.date || "");
    return `<div style="white-space:pre-wrap;overflow-wrap:break-word;line-height:1.25;font-size:${el.fontSize}pt;color:${el.color};` +
      `text-align:${el.align};font-weight:${el.bold ? 700 : 400};font-style:${el.italic ? "italic" : "normal"};` +
      `${el.fontFamily ? `font-family:${el.fontFamily};` : ""}">${escape(text)}</div>`;
  }
  return "";
}

export function elementCss(el: PageElement) {
  const border = el.type === "box" && el.borderWidth ? `border:${el.borderWidth}px ${el.borderStyle} ${el.borderColor};` : "";
  return `position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;box-sizing:border-box;` +
    `opacity:${el.opacity};${el.rotate ? `transform:rotate(${el.rotate}deg);` : ""}` +
    `${el.fill ? `background:${el.fill};` : ""}${border}${el.radius ? `border-radius:${el.radius}px;` : ""}`;
}

export const layerHtml = (elements: PageElement[] = [], page: number, meta?: { title?: string; date?: string }) =>
  elements.filter((el) => onPage(el, page)).map((el) => `<div style="${elementCss(el)}">${elementBody(el, meta)}</div>`).join("");

export const today = () => new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
