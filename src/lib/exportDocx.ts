//@ts-nocheck
/* Tokens + styles → real .docx via the `docx` package.
   The one Word exporter: web app, VS Code extension and CLI all use it.

   Anything that needs a browser (rasterising images / diagrams / watermark) is
   injected through `opts.assets`, so the same code also runs in plain Node. */
import {
  Document, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun,
  WidthType, TableLayoutType, BorderStyle, AlignmentType, ExternalHyperlink, InternalHyperlink,
  Bookmark, LevelFormat, Header, Footer, PageNumber, HeadingLevel, TabStopType, ShadingType,
  LineRuleType, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, HorizontalPositionAlign, VerticalPositionAlign,
} from "docx";
import { codeFontSize, plainText } from "./parser";
import { getPageGeometry } from "./page";
import { COMPACT } from "./styles";
import { interpolate } from "./chrome";
import { latexToDocx } from "./math";

const half = (pt) => Math.round(pt * 2);      // docx font sizes are half-points
const tw = (pt) => Math.round(pt * 20);       // points → twips
const pxTw = (px) => Math.round(px * 15);     // CSS px → twips

function hex(c, fallback = "000000") {
  if (!c) return fallback;
  const s = String(c).trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((x) => x + x).join("").toUpperCase();
  m = s.match(/^#([0-9a-f]{6})/i);
  if (m) return m[1].toUpperCase();
  m = s.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  return fallback;
}

/* Blend a colour over white (preview callouts use translucent backgrounds). */
const tint = (color, alpha) =>
  hex(`#${color}`).match(/../g).map((h) => Math.round(255 - (255 - parseInt(h, 16)) * alpha).toString(16).padStart(2, "0")).join("").toUpperCase();

/* CSS font stacks name fonts Word doesn't have (system-ui …) and Word would
   silently fall back to Times New Roman. Pick a real Word font. */
export function wordFont(stack = "") {
  const names = stack.split(",").map((n) => n.replace(/['"]/g, "").trim()).filter(Boolean);
  const generic = /^(system-ui|-apple-system|blinkmacsystemfont|ui-sans-serif|ui-serif|ui-monospace|sans-serif|serif|monospace)$/i;
  const named = names.find((n) => !generic.test(n));
  if (named) return named;
  if (names.some((n) => /mono/i.test(n))) return "Consolas";
  if (names.some((n) => /^(ui-)?serif$/i.test(n))) return "Times New Roman";
  return "Arial";
}

const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
const ALERT_COLORS = { note: "0284C7", tip: "059669", important: "7C3AED", warning: "D97706", caution: "DC2626" };

/* Per-element overrides from the inspector: "color:#f00;font-size:18pt" */
function overrideStyle(css = "") {
  const map = Object.fromEntries(
    css.split(";").map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]).filter(([k, v]) => k && v)
  );
  const run = {};
  if (map.color) run.color = hex(map.color);
  if (map["font-size"]) run.size = half(parseFloat(map["font-size"]));
  if (map["font-family"]) run.font = wordFont(map["font-family"]);
  if (map["font-weight"]) run.bold = /bold|[6-9]00/.test(map["font-weight"]);
  if (map["font-style"]) run.italics = map["font-style"] === "italic";
  if (map["text-transform"]) run.allCaps = map["text-transform"] === "uppercase";
  return { run, para: map["text-align"] ? { alignment: ALIGN[map["text-align"]] } : {} };
}

export interface DocxAssets {
  image?: (src: string) => Promise<any>;       // → { data, type, width, height } | null
  mermaid?: (code: string) => Promise<any>;
  watermark?: (cfg: any, fontFamily: string) => Promise<any>;
  /* a template's placed elements as full-page pictures */
  layers?: { first?: any; rest?: any };
  cover?: any;                                  // full-page image of the preview cover
}

export interface ExportDocxOptions {
  hrPageBreak?: boolean;
  showPageNumbers?: boolean;
  documentMeta?: any;
  tocOptions?: any;
  pageMap?: Record<string, number>;
  overrides?: Record<string, string>;
  assets?: DocxAssets;
}

export async function exportDocx(blocks: any[], st: any, fileName = "document", opts: ExportDocxOptions = {}) {
  const assets = opts.assets || {};
  const meta = { title: fileName, ...(opts.documentMeta || {}) };
  const geom = getPageGeometry(st.page.margin || "normal");
  const contentPx = geom.contentWidth;
  const contentTw = pxTw(contentPx);

  const bodyFont = wordFont(st.page.fontFamily);
  const bodyPt = st.page.fontSize;
  const bodyColor = hex(st.page.textColor);
  const bodyRun = { font: bodyFont, size: half(bodyPt), color: bodyColor };
  const headingFont = st.heading.fontFamily && st.heading.fontFamily !== "default" ? wordFont(st.heading.fontFamily) : bodyFont;
  const titleFont = st.title.fontFamily && st.title.fontFamily !== "default" ? wordFont(st.title.fontFamily) : headingFont;
  const linkColor = hex(st.link.color);
  const borderColor = hex(st.table.borderColor, "DDDDDD");
  // Word's "multiple" line spacing is relative to the font's own ~1.15 line height.
  const lineFor = (lh) => Math.round((lh / 1.15) * 240);
  const bodyLine = lineFor(st.page.lineHeight || 1.5);
  const space = st.page.compact ? COMPACT.space : 1;
  const image = st.page.compact ? COMPACT.image : 1;

  const numbering = { config: [] };
  const anchors = new Map();
  const anchor = (id = "") => {
    if (!anchors.has(id)) {
      const base = "h_" + id.replace(/[^\p{L}\p{N}_]/gu, "_").slice(0, 34);
      const used = new Set(anchors.values());
      let name = base;
      for (let n = 1; used.has(name); n++) name = `${base}_${n}`;
      anchors.set(id, name);
    }
    return anchors.get(id);
  };

  /* ── images ─────────────────────────────────────────────────────────────── */
  const picture = (img, maxW, maxH, alt = "") => {
    let { width, height } = img;
    const scale = Math.min(1, maxW / width, (maxH * image) / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    return new ImageRun({
      data: img.data, type: img.type, transformation: { width, height },
      altText: { title: alt || "image", description: alt || "image", name: alt || "image" },
    });
  };

  async function imageRun(src, alt, { maxW = contentPx, maxH = 220, height, width } = {}) {
    let img = null;
    try { img = await assets.image?.(src); } catch { /* fall back to alt text */ }
    if (!img) return new TextRun({ text: `[Image: ${alt || src}]`, color: "888888", italics: true });
    const ratio = img.width / img.height;
    if (width) img = { ...img, width, height: width / ratio };
    else if (height) img = { ...img, height, width: height * ratio };
    return picture(img, maxW, maxH, alt);
  }

  /* ── inline runs ────────────────────────────────────────────────────────── */
  async function runs(inline, base = bodyRun) {
    const out = [];
    for (const r of Array.isArray(inline) ? inline : []) {
      const common = {
        ...base,
        bold: Boolean(base.bold || r.bold),
        italics: Boolean(base.italics || r.italic),
        strike: Boolean(r.strike),
      };
      const lines = (extra) => String(r.text ?? "").split("\n").flatMap((part, i) => [
        ...(i ? [new TextRun({ ...common, break: 1 })] : []),
        ...(part ? [new TextRun({ ...common, ...extra, text: part })] : []),
      ]);

      switch (r.t) {
        case "math": {
          const eq = latexToDocx(r.math || r.text || "");
          out.push(eq || new TextRun({ ...common, text: r.math || r.text, font: "Cambria Math", italics: true }));
          break;
        }
        case "footnote-ref":
          out.push(new InternalHyperlink({
            anchor: anchor(`fn-${r.footnoteId}`),
            children: [new TextRun({ ...common, text: `[${r.footnoteId}]`, superScript: true, color: linkColor, bold: true })],
          }));
          break;
        case "code":
          out.push(...lines({ font: "Consolas", size: Math.round((common.size || bodyRun.size) * 0.9), color: hex(st.code.color), shading: { type: ShadingType.CLEAR, fill: hex(st.code.bg, "F3F4F6") } }));
          break;
        case "link": {
          const children = lines({ color: linkColor, underline: st.link.underline !== false ? {} : undefined });
          const href = r.href || "";
          if (href.startsWith("#")) out.push(new InternalHyperlink({ anchor: anchor(decodeURIComponent(href.slice(1))), children }));
          else if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^(javascript|data|vbscript):/i.test(href)) out.push(new ExternalHyperlink({ link: href, children }));
          else out.push(...children);
          break;
        }
        case "image":
          out.push(await imageRun(r.src, r.text, r.diagram ? { maxH: 480 } : {}));
          break;
        case "linked-image": {
          const img = await imageRun(r.src, r.text, { height: 28, maxH: 28 });
          out.push(/^https?:/i.test(r.href) ? new ExternalHyperlink({ link: r.href, children: [img] }) : img);
          out.push(new TextRun(" "));
          break;
        }
        default:
          out.push(...lines({}));
      }
    }
    return out;
  }

  const children = [];
  const tighten = (s) => ({ ...s, ...(s.before ? { before: Math.round(s.before * space) } : {}), ...(s.after ? { after: Math.round(s.after * space) } : {}) });
  const para = (p) => children.push(new Paragraph(p.spacing && space !== 1 ? { ...p, spacing: tighten(p.spacing) } : p));
  // Word merges touching borders/shading of adjacent paragraphs; a tiny spacer keeps blocks apart.
  const spacer = (after = 120) => para({ spacing: { before: 0, after, line: 40, lineRule: "exact" }, children: [] });

  /* ── lists ──────────────────────────────────────────────────────────────── */
  let listCount = 0;
  // same indent step as the preview (18pt per level)
  numbering.config.push({
    reference: "bullets",
    levels: Array.from({ length: 9 }, (_, i) => ({
      level: i, format: LevelFormat.BULLET, text: ["•", "◦", "▪"][i % 3], alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 360 * (i + 1), hanging: 360 } } },
    })),
  });
  async function list(b, depth, ov) {
    const level = Math.min(depth, 8);
    let reference;
    if (b.ordered) {
      reference = `ol-${listCount++}`;
      numbering.config.push({
        reference,
        levels: Array.from({ length: 9 }, (_, i) => ({
          level: i, format: LevelFormat.DECIMAL, text: `%${i + 1}.`, alignment: AlignmentType.START,
          start: i === level ? Number(b.start ?? 1) : 1,
          style: { paragraph: { indent: { left: 360 * (i + 1), hanging: 360 } } },
        })),
      });
    }
    for (const item of b.items) {
      const task = item.checked !== undefined;
      const content = await runs(item.inline, { ...bodyRun, ...ov.run });
      if (task) content.unshift(new TextRun({ ...bodyRun, font: "Segoe UI Symbol", text: item.checked ? "☒\t" : "☐\t" }));
      para({
        ...(task
          ? { indent: { left: 360 * (level + 1), hanging: 360 }, tabStops: [{ type: TabStopType.LEFT, position: 360 * (level + 1) }] }
          : { numbering: { reference: b.ordered ? reference : "bullets", level } }),
        spacing: { line: bodyLine, lineRule: LineRuleType.AUTO, before: 60, after: 60 },
        children: content,
        ...ov.para,
      });
      if (item.children) await list(item.children, depth + 1, ov);
    }
  }

  /* ── tables ─────────────────────────────────────────────────────────────── */
  async function table(headers, rows, alignments = [], ov = { run: {} }) {
    const n = Math.max(1, headers.length);
    // weight columns by their longest text, like the browser's auto layout does
    const weights = Array.from({ length: n }, (_, c) =>
      Math.min(60, Math.max(6, ...[headers, ...rows].map((r) => plainText(r[c] || []).length))));
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => Math.floor((w / total) * contentTw));
    const border = { style: BorderStyle.SINGLE, size: 6, color: borderColor };

    const row = async (cells, isHeader, striped) => new TableRow({
      tableHeader: isHeader,
      cantSplit: true,
      children: await Promise.all(Array.from({ length: n }, async (_, c) => new TableCell({
        width: { size: widths[c], type: WidthType.DXA },
        shading: isHeader ? { type: ShadingType.CLEAR, fill: hex(st.table.headerBg) }
          : striped ? { type: ShadingType.CLEAR, fill: hex(st.table.stripeColor, "F9FAFB") } : undefined,
        margins: { top: tw(st.page.compact ? 3 : 5), bottom: tw(st.page.compact ? 3 : 5), left: tw(8), right: tw(8) },
        children: [new Paragraph({
          alignment: ALIGN[alignments[c] || (isHeader ? st.table.headerAlign : "") || "left"],
          spacing: { line: bodyLine, lineRule: LineRuleType.AUTO },
          children: await runs(cells[c] || [], {
            ...bodyRun, ...ov.run,
            ...(isHeader ? { color: hex(st.table.headerColor), bold: true } : {}),
          }),
        })],
      }))),
    });

    const out = [await row(headers, true, false)];
    for (let i = 0; i < rows.length; i++) out.push(await row(rows[i], false, st.table.striped && i % 2 === 1));
    children.push(new Table({
      layout: TableLayoutType.FIXED,
      width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      columnWidths: widths,
      borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
      rows: out,
    }));
    spacer(tw(8));
  }

  /* ── raw HTML blocks ────────────────────────────────────────────────────── */
  async function html(raw) {
    if (typeof DOMParser === "undefined") {
      const text = raw.replace(/<!--[\s\S]*?-->|<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (text) para({ spacing: { after: 120 }, children: [new TextRun({ ...bodyRun, text })] });
      return;
    }
    const doc = new DOMParser().parseFromString(`<body>${raw}</body>`, "text/html");
    let pending = [];
    let pendingAlign;
    const flush = () => {
      if (pending.length) para({ alignment: pendingAlign, spacing: { after: 120 }, children: pending });
      pending = [];
    };
    const BLOCK = /^(div|p|section|article|header|footer|figure|figcaption|details|summary|center|blockquote|h[1-6]|li|ul|ol|tr)$/;

    async function walk(node, run, align) {
      if (node.nodeType === 3) {
        const text = node.textContent.replace(/\s+/g, " ");
        if (text.trim() || (pending.length && text)) { pending.push(new TextRun({ ...run, text })); pendingAlign = align; }
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (/^(script|style|template)$/.test(tag)) return;
      const a = ALIGN[(node.getAttribute("align") || node.style?.textAlign || "").toLowerCase()] || (tag === "center" ? AlignmentType.CENTER : align);
      if (tag === "img") {
        const dim = (k) => parseFloat(node.getAttribute(k) || node.style?.[k]) || undefined;
        const w = dim("width"), h = dim("height");
        pending.push(await imageRun(node.getAttribute("src"), node.getAttribute("alt") || node.getAttribute("title"),
          { width: w, height: w ? undefined : h, maxH: 600 }));
        pendingAlign = align;
        return;
      }
      if (tag === "br") { pending.push(new TextRun({ break: 1 })); return; }
      if (tag === "hr") { flush(); para({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: borderColor } }, children: [] }); return; }
      if (tag === "table") {
        flush();
        const rows = Array.from(node.querySelectorAll("tr")).map((tr) =>
          Array.from(tr.children).map((td) => [{ t: "text", text: td.textContent.trim() }]));
        if (rows.length) await table(rows[0], rows.slice(1));
        return;
      }
      if (tag === "pre") { flush(); code(node.textContent.replace(/\n$/, "")); return; }

      const next = { ...run };
      if (/^(b|strong|th|summary)$/.test(tag) || /^h[1-6]$/.test(tag)) next.bold = true;
      if (/^(i|em)$/.test(tag)) next.italics = true;
      if (/^(code|kbd)$/.test(tag)) next.font = "Consolas";
      if (tag === "sub") next.subScript = true;
      if (tag === "sup") next.superScript = true;
      if (/^h[1-6]$/.test(tag)) { next.color = hex(st.heading.color); next.size = half(Math.max(bodyPt, st.heading.fontSize + 4 - Number(tag[1]) * 2)); }
      if (node.style?.color) next.color = hex(node.style.color, next.color);

      if (tag === "a" && /^(https?|mailto):/i.test(node.getAttribute("href") || "")) {
        const start = pending.length;
        next.color = linkColor;
        for (const c of node.childNodes) await walk(c, next, a);
        const inner = pending.splice(start);
        if (inner.length) pending.push(new ExternalHyperlink({ link: node.getAttribute("href"), children: inner }));
        return;
      }
      const block = BLOCK.test(tag);
      if (block) flush();
      if (tag === "li") pending.push(new TextRun({ ...run, text: "• " }));
      for (const c of node.childNodes) await walk(c, next, a);
      if (block) flush();
    }
    for (const c of doc.body.childNodes) await walk(c, bodyRun, undefined);
    flush();
  }

  function code(text) {
    const size = half(codeFontSize(text, bodyPt - 1));
    const fill = hex(st.code.bg, "F3F4F6");
    const edge = { style: BorderStyle.SINGLE, size: 4, color: st.code.border ? hex(st.code.borderColor, "E5E7EB") : fill, space: 6 };
    spacer(tw(6));
    for (const line of text.split("\n")) {
      para({
        style: "Code",
        border: { top: edge, bottom: edge, left: edge, right: edge },
        indent: { left: tw(8), right: tw(8) },
        shading: { type: ShadingType.CLEAR, fill },
        children: [new TextRun({ text: line.replace(/\t/g, "    "), font: "Consolas", size, color: hex(st.code.color) })],
      });
    }
    spacer(tw(10));
  }

  /* ── table of contents (same entries and page numbers as the preview) ──── */
  const tocOpts = opts.tocOptions || {};
  function toc() {
    const entries = blocks.filter((h) => h.type === "heading" && !h.isTitle && h.level <= (tocOpts.maxDepth ?? 3));
    if (!entries.length) return;
    const accent = hex(st.heading.color || st.title.color);
    para({
      spacing: { after: 200 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: accent, space: 4 } },
      children: [new TextRun({ text: tocOpts.title ?? "Table of Contents", font: headingFont, size: half(bodyPt + 4), bold: true, color: accent })],
    });
    const leader = { dotted: "dot", lines: "underscore", plain: "none" }[tocOpts.style ?? "dotted"];
    for (const h of entries) {
      const page = opts.pageMap?.[h.id];
      const run = { ...bodyRun, bold: h.level === 2 };
      para({
        indent: { left: tw(Math.max(0, h.level - 2) * 16) },
        tabStops: [{ type: TabStopType.RIGHT, position: contentTw, leader }],
        spacing: { before: 40, after: 40 },
        children: [new InternalHyperlink({
          anchor: anchor(h.id),
          children: [new TextRun({ ...run, text: plainText(h.inline) }), ...(page ? [new TextRun({ ...run, text: `\t${page}` })] : [])],
        })],
      });
    }
    spacer(tw(18));
  }

  /* ── blocks ─────────────────────────────────────────────────────────────── */
  const hasMarker = blocks.some((b) => b.type === "toc");
  if (!hasMarker && tocOpts.enabled && tocOpts.insertAtTop) toc();
  // the preview addresses overrides by rendered index
  const offset = !hasMarker && tocOpts.enabled && tocOpts.insertAtTop ? 1 : 0;

  for (let index = 0; index < blocks.length; index++) {
    const b = blocks[index];
    const ov = overrideStyle(opts.overrides?.[index + offset]);
    switch (b.type) {
      case "toc":
        toc();
        break;
      case "heading": {
        const isTitle = b.isTitle;
        const size = isTitle ? st.title.fontSize : b.level <= 2 ? st.heading.fontSize : Math.max(st.heading.fontSize - 2, bodyPt + 1);
        const run = {
          font: isTitle ? titleFont : headingFont,
          size: half(size),
          color: hex(isTitle ? st.title.color : st.heading.color),
          bold: true,
          allCaps: Boolean(isTitle ? st.title.uppercase : st.heading.uppercase),
          characterSpacing: tw(((isTitle ? st.title.letterSpacing : st.heading.letterSpacing) || 0) * 0.75),
          ...ov.run,
        };
        const rule = isTitle ? st.title.rule : st.heading.rule;
        para({
          heading: HEADINGS[b.level - 1],
          keepNext: true,
          alignment: isTitle ? ALIGN[st.title.align] || AlignmentType.LEFT : AlignmentType.LEFT,
          spacing: { before: isTitle ? 0 : tw(16), after: tw(isTitle ? 14 : 6), line: lineFor(st.page.lineHeight || 1.5), lineRule: LineRuleType.AUTO },
          border: rule ? { bottom: {
            style: BorderStyle.SINGLE,
            size: Math.round((isTitle ? st.title.ruleWidth || 2 : st.heading.ruleWidth || 1) * 6),
            color: hex(isTitle ? st.title.ruleColor : st.heading.ruleColor || st.heading.color),
            space: isTitle ? 8 : 4,
          } } : undefined,
          children: [new Bookmark({ id: anchor(b.id), children: await runs(b.inline, run) })],
          ...ov.para,
        });
        break;
      }
      case "paragraph": {
        // the preview shows ![images] as centred blocks of their own
        let text = [];
        const flush = async () => {
          if (!text.some((r) => r.t !== "text" || r.text.trim()) && b.inline.some((r) => r.t === "image")) { text = []; return; }
          para({ spacing: { line: bodyLine, lineRule: LineRuleType.AUTO, after: tw(8) }, children: await runs(text, { ...bodyRun, ...ov.run }), ...ov.para });
          text = [];
        };
        for (const r of b.inline) {
          if (r.t !== "image") { text.push(r); continue; }
          if (text.length) await flush();
          para({ alignment: AlignmentType.CENTER, spacing: { before: tw(12), after: tw(12) }, children: [await imageRun(r.src, r.text, r.diagram ? { maxH: 480 } : {})] });
        }
        if (text.length || !b.inline.length) await flush();
        break;
      }
      case "list":
        await list(b, 0, ov);
        spacer(tw(8));
        break;
      case "table":
        await table(b.headers, b.rows, b.alignments, ov);
        break;
      case "blockquote": {
        const fill = st.blockquote.bg && st.blockquote.bg !== "transparent" ? hex(st.blockquote.bg, null) : null;
        const content = [];
        for (let i = 0; i < b.lines.length; i++) {
          if (i) content.push(new TextRun({ break: 1 }));
          content.push(...await runs(b.lines[i], { ...bodyRun, color: hex(st.blockquote.color), italics: st.blockquote.italic, ...ov.run }));
        }
        para({
          indent: { left: tw(12) },
          spacing: { line: bodyLine, lineRule: LineRuleType.AUTO, before: tw(10), after: tw(10) },
          shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
          border: { left: { style: BorderStyle.SINGLE, size: Math.min(96, Math.round((st.blockquote.borderWidth || 3) * 6)), color: hex(st.blockquote.borderColor), space: 9 } },
          children: content,
          ...ov.para,
        });
        break;
      }
      case "callout": {
        const color = ALERT_COLORS[b.alertType] || ALERT_COLORS.note;
        const content = [new TextRun({ ...bodyRun, text: b.alertTitle || "Note", color, bold: true })];
        for (const l of b.lines) {
          content.push(new TextRun({ break: 1 }));
          content.push(...await runs(l, { ...bodyRun, ...ov.run }));
        }
        const edge = { style: BorderStyle.SINGLE, size: 2, color: tint(color, 0.06), space: 8 };
        spacer(tw(6));
        para({
          indent: { left: tw(12), right: tw(8) },
          spacing: { line: bodyLine, lineRule: LineRuleType.AUTO },
          shading: { type: ShadingType.CLEAR, fill: tint(color, 0.06) },
          border: { left: { style: BorderStyle.SINGLE, size: 21, color, space: 9 }, top: edge, bottom: edge, right: edge },
          children: content,
        });
        spacer(tw(10));
        break;
      }
      case "math": {
        const eq = latexToDocx(b.math || "");
        para({
          alignment: AlignmentType.CENTER,
          spacing: { before: tw(10), after: tw(10) },
          children: [eq || new TextRun({ ...bodyRun, text: b.math || "", font: "Cambria Math", italics: true })],
        });
        break;
      }
      case "code":
        code(b.text);
        break;
      case "mermaid": {
        let img = null;
        try { img = await assets.mermaid?.(b.text); } catch { /* invalid diagram */ }
        if (!img) { code(b.text); break; } // no renderer: keep the diagram source
        para({ alignment: AlignmentType.CENTER, spacing: { before: tw(14), after: tw(14) }, children: [picture(img, contentPx, 420, "diagram")] });
        break;
      }
      case "html":
        await html(b.raw);
        break;
      case "hr":
        if (opts.hrPageBreak || b.pageBreak) para({ pageBreakBefore: true, spacing: { after: 0 }, children: [] });
        else para({ border: { bottom: { style: BorderStyle.DASHED, size: 6, color: borderColor, space: 1 } }, spacing: { before: tw(14), after: tw(14) }, children: [] });
        break;
      case "footnotes": {
        para({
          spacing: { before: tw(20), after: 80 },
          border: { top: { style: BorderStyle.SINGLE, size: 6, color: borderColor, space: 8 } },
          children: [new TextRun({ text: "FOOTNOTES", font: bodyFont, size: half(9), color: "888888", bold: true })],
        });
        for (const note of b.notes || []) {
          const run = { ...bodyRun, size: half(Math.max(bodyPt - 1.5, 8)) };
          para({
            spacing: { after: 40 },
            children: [new Bookmark({
              id: anchor(`fn-${note.id}`),
              children: [new TextRun({ ...run, text: `[${note.id}] `, color: linkColor, bold: true }), ...await runs(note.runs, run)],
            })],
          });
        }
        break;
      }
      default:
        break;
    }
  }

  /* ── header, footer, watermark ──────────────────────────────────────────── */
  const showNumbers = opts.showPageNumbers ?? st.page.showPageNumbers !== false;
  const chromeRun = { font: bodyFont, size: half(8), color: "888888" };
  const tabs = [{ type: TabStopType.RIGHT, position: contentTw }];

  // "{{page}}" becomes a live Word field
  const fieldRuns = (text, run) => text.split(/(\{\{page\}\}|\{\{totalPages\}\})/i).filter(Boolean).map((part) => {
    if (/^\{\{page\}\}$/i.test(part)) return new TextRun({ ...run, children: [PageNumber.CURRENT] });
    if (/^\{\{totalPages\}\}$/i.test(part)) return new TextRun({ ...run, children: [PageNumber.TOTAL_PAGES] });
    return new TextRun({ ...run, text: part });
  });
  const chromeText = (t) => interpolate(t.replace(/{{page}}/gi, "\u0001").replace(/{{totalPages}}/gi, "\u0002"), meta)
    .replace(/\u0001/g, "{{page}}").replace(/\u0002/g, "{{totalPages}}");

  const buildChrome = async (layer) => {
  const headerKids = [];
  if (layer) {
    headerKids.push(new Paragraph({
      spacing: { after: 0 },
      children: [new ImageRun({
        data: layer.data, type: layer.type, transformation: { width: 794, height: 1123 },
        floating: {
          behindDocument: true, allowOverlap: true,
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
        },
        altText: { title: "template", description: "template design", name: "template" },
      })],
    }));
  }
  const wm = st.watermark;
  if (wm?.enabled && wm.text) {
    let img = null;
    try { img = await assets.watermark?.(wm, st.page.fontFamily); } catch { /* skip */ }
    if (img) {
      headerKids.push(new Paragraph({
        spacing: { after: 0 },
        children: [new ImageRun({
          data: img.data, type: img.type, transformation: { width: img.width, height: img.height },
          floating: {
            behindDocument: true, allowOverlap: true,
            horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, align: HorizontalPositionAlign.CENTER },
            verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, align: VerticalPositionAlign.CENTER },
          },
          altText: { title: "watermark", description: wm.text, name: "watermark" },
        })],
      }));
    }
  }
  if (st.page.backgroundUrl) {
    let img = null;
    try { img = await assets.image?.(st.page.backgroundUrl); } catch { /* skip */ }
    if (img) {
      headerKids.push(new Paragraph({
        spacing: { after: 0 },
        children: [new ImageRun({
          data: img.data, type: img.type, transformation: { width: 794, height: 1123 },
          floating: {
            behindDocument: true, allowOverlap: true,
            horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
            verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
          },
          altText: { title: "background", description: "page background", name: "background" },
        })],
      }));
    }
  }
  if (st.header?.enabled) {
    const left = [];
    if (st.header.logoUrl) left.push(await imageRun(st.header.logoUrl, "logo", { height: 16, maxH: 16 }), new TextRun(" "));
    const leftText = fieldRuns(chromeText(st.header.leftText ?? "{{title}}"), chromeRun);
    const rightText = fieldRuns(chromeText(st.header.rightText ?? "{{organization}}"), chromeRun);
    const centered = st.header.layout === "center";
    const gap = () => new TextRun({ ...chromeRun, text: centered ? " " : "\t" });
    headerKids.push(new Paragraph({
      tabStops: centered ? undefined : tabs,
      alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT,
      border: st.header.showRule !== false ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: hex(st.page.borderColor, "CCCCCC"), space: 4 } } : undefined,
      children: st.header.layout === "logo-right"
        ? [...rightText, gap(), ...leftText, ...left.reverse()]
        : [...left, ...leftText, gap(), ...rightText],
    }));
  }

  const numberRun = { font: bodyFont, size: half(st.page.pageNumberSize || 8), color: hex(st.page.pageNumberColor, "888888") };
  const format = st.page.pageNumberFormat || "Page X of Y";
  const numberTemplate = { "X / Y": "{{page}} / {{totalPages}}", "X": "{{page}}", "— X —": "— {{page}} —" }[format] || "Page {{page}} of {{totalPages}}";
  const footerKids = [];
  // Page-number fields have no cached text, so some apps draw them in the paragraph style.
  let fieldStyle = { size: numberRun.size, color: numberRun.color };
  if (st.footer?.enabled) {
    const banner = st.footer.bannerColor ? hex(st.footer.bannerColor) : null;
    const onBanner = banner ? { color: hex(st.footer.textColor, "FFFFFF") } : {};
    fieldStyle = { ...fieldStyle, ...onBanner };
    const centered = st.footer.layout === "center";
    footerKids.push(new Paragraph({
      style: "PageNumber",
      tabStops: centered ? undefined : tabs,
      alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT,
      shading: banner ? { type: ShadingType.CLEAR, fill: banner } : undefined,
      border: st.footer.showRule ? { top: { style: BorderStyle.SINGLE, size: 6, color: hex(st.page.borderColor, "CCCCCC"), space: 4 } } : undefined,
      children: [
        ...fieldRuns(chromeText(st.footer.leftText ?? "Confidential"), { ...chromeRun, ...onBanner }),
        new TextRun({ ...chromeRun, text: centered ? "  " : "\t" }),
        ...fieldRuns(showNumbers ? numberTemplate : chromeText(st.footer.rightText || ""), { ...numberRun, ...onBanner }),
      ],
    }));
  } else if (showNumbers) {
    footerKids.push(new Paragraph({
      style: "PageNumber",
      alignment: ALIGN[st.page.pageNumberAlign || "center"],
      children: fieldRuns(numberTemplate, numberRun),
    }));
  }
    return { headerKids, footerKids, fieldStyle };
  };

  const { layers } = assets;
  const differs = Boolean(layers) && layers.first !== layers.rest;
  const main = await buildChrome(layers?.rest);
  const front = differs ? await buildChrome(layers.first) : null;
  const headerOf = (kids) => (kids.length ? new Header({ children: kids }) : undefined);
  const footerOf = (kids) => (kids.length ? new Footer({ children: kids }) : undefined);
  const { fieldStyle } = main;

  /* ── page set-up ────────────────────────────────────────────────────────── */
  const style = st.page.borderStyle || "none";
  const pageEdge = style !== "none" ? {
    style: { solid: BorderStyle.SINGLE, dashed: BorderStyle.DASHED, dotted: BorderStyle.DOTTED, double: BorderStyle.DOUBLE }[style] || BorderStyle.SINGLE,
    size: Math.min(96, Math.max(2, Math.round((st.page.borderWidth || 1) * 6))),
    color: hex(st.page.borderColor, "CCCCCC"),
    space: Math.min(31, Math.round((st.page.borderInset || 8) * 0.75)),
  } : null;

  const size = { width: 11906, height: 16838 }; // A4, like the preview
  const sections = [];
  if (assets.cover) {
    sections.push({
      properties: { page: { size, margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 } } },
      children: [new Paragraph({
        spacing: { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO },
        children: [new ImageRun({ data: assets.cover.data, type: assets.cover.type, transformation: { width: 790, height: 1116 } })],
      })],
    });
  }
  sections.push({
    properties: {
      titlePage: differs,
      page: {
        size,
        margin: {
          top: pxTw(geom.marginTop),
          // the preview keeps 24px above the footer free
          bottom: pxTw(geom.marginBottom + (showNumbers ? 24 : 0)),
          left: pxTw(geom.marginLeft),
          right: pxTw(geom.marginRight),
          header: pxTw(geom.marginTop * 0.4),
          footer: pxTw(geom.marginBottom * 0.4),
        },
        borders: pageEdge ? { pageBorderTop: pageEdge, pageBorderBottom: pageEdge, pageBorderLeft: pageEdge, pageBorderRight: pageEdge, pageBorders: { offsetFrom: "page" } } : undefined,
      },
    },
    headers: { default: headerOf(main.headerKids), first: front ? headerOf(front.headerKids) || new Header({ children: [new Paragraph({})] }) : undefined },
    footers: { default: footerOf(main.footerKids), first: front ? footerOf(front.footerKids) : undefined },
    children,
  });

  const headingStyle = (id, name) => ({ id, name, basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: headingFont, bold: true, color: hex(st.heading.color) } });

  return new Document({
    title: meta.title,
    creator: meta.author || "MD → Docs",
    numbering,
    background: st.page.bg && hex(st.page.bg, "FFFFFF") !== "FFFFFF" ? { color: hex(st.page.bg) } : undefined,
    styles: {
      default: { document: { run: bodyRun, paragraph: { spacing: { after: 0 } } } },
      paragraphStyles: [
        ...[1, 2, 3, 4, 5, 6].map((n) => headingStyle(`Heading${n}`, `heading ${n}`)),
        { id: "Code", name: "Code", basedOn: "Normal", quickFormat: true, paragraph: { spacing: { before: 0, after: 0, line: lineFor(1.45), lineRule: LineRuleType.AUTO } }, run: { font: "Consolas" } },
        { id: "PageNumber", name: "Page Number Line", basedOn: "Normal", run: { font: bodyFont, ...fieldStyle } },
      ],
    },
    sections,
  });
}
