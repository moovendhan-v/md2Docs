/* Builds a custom template from a company's Word file: its fonts, colours,
   type sizes, page margins, header text and logo. */
import JSZip from "jszip";
import { TEMPLATES } from "./templates";
import { normalizeStyles } from "./styles";

const attr = (xml: string | undefined, tag: string, name: string) =>
  xml?.match(new RegExp(`<${tag}\\b[^>]*?\\b${name}="([^"]*)"`))?.[1];

const styleXml = (styles: string, id: string) =>
  styles.match(new RegExp(`<w:style\\b[^>]*w:styleId="${id}"[\\s\\S]*?</w:style>`))?.[0];

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export async function templateFromDocx(data: ArrayBuffer | Uint8Array, name: string) {
  const zip = await JSZip.loadAsync(data);
  const read = async (path: string) => (await zip.file(path)?.async("string")) || "";
  const styles = await read("word/styles.xml");
  if (!styles) throw new Error("That is not a Word document");
  const theme = await read("word/theme/theme1.xml");
  const doc = await read("word/document.xml");

  const scheme = (tag: string) => {
    const block = theme.match(new RegExp(`<a:${tag}>[\\s\\S]*?</a:${tag}>`))?.[0];
    return attr(block, "a:srgbClr", "val") || attr(block, "a:sysClr", "lastClr");
  };
  const themeFont = (kind: string) =>
    attr(theme.match(new RegExp(`<a:${kind}Font>[\\s\\S]*?</a:${kind}Font>`))?.[0], "a:latin", "typeface");

  const font = (xml?: string) => {
    const direct = attr(xml, "w:rFonts", "w:ascii");
    const themed = attr(xml, "w:rFonts", "w:asciiTheme");
    const found = direct || (themed && themeFont(themed.startsWith("major") ? "major" : "minor"));
    // single quotes: this goes inside style="…" attributes
    return found ? `'${found.replace(/[^\p{L}\p{N} _-]/gu, "")}', sans-serif` : undefined;
  };
  const color = (xml?: string) => {
    const themed = attr(xml, "w:color", "w:themeColor");
    const value = attr(xml, "w:color", "w:val");
    const hex = value && value !== "auto" ? value : themed && scheme(themed.replace(/^text/, "dk").replace(/^background/, "lt"));
    return /^[0-9a-f]{6}$/i.test(hex || "") ? `#${hex}` : undefined;
  };
  const size = (xml?: string) => {
    const half = Number(attr(xml, "w:sz", "w:val"));
    return half ? half / 2 : undefined;
  };

  const defaults = styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0];
  const normal = styleXml(styles, "Normal");
  const h1 = styleXml(styles, "Heading1");
  const title = styleXml(styles, "Title");
  const heading = styleXml(styles, "Heading2") || h1;

  const st = normalizeStyles(TEMPLATES.boardroom.styles);
  const set = (target: any, key: string, value: unknown) => { if (value !== undefined) target[key] = value; };
  set(st.page, "fontFamily", font(normal) || font(defaults));
  set(st.page, "fontSize", size(normal) || size(defaults));
  set(st.page, "textColor", color(normal) || color(defaults));
  set(st.title, "fontFamily", font(title) || font(h1));
  set(st.title, "fontSize", size(title) || size(h1));
  set(st.title, "color", color(title) || color(h1));
  set(st.heading, "fontFamily", font(heading));
  set(st.heading, "fontSize", size(heading));
  set(st.heading, "color", color(heading));

  const accent = color(heading) || (scheme("accent1") && `#${scheme("accent1")}`);
  if (accent) {
    st.title.ruleColor = st.heading.ruleColor = st.blockquote.borderColor = st.table.headerBg = accent;
  }

  const margin = doc.match(/<w:pgMar\b[^>]*>/)?.[0];
  if (margin) {
    const px = (side: string) => {
      const twips = Number(attr(margin, "w:pgMar", `w:${side}`));
      return Number.isFinite(twips) ? Math.min(150, Math.max(24, Math.round(twips / 15))) : 75;
    };
    st.page.margin = { top: px("top"), bottom: px("bottom"), left: px("left"), right: px("right") };
  }

  // the first header that has text or a picture
  for (const path of Object.keys(zip.files).filter((p) => /^word\/header\d*\.xml$/.test(p)).sort()) {
    const xml = await read(path);
    const text = decode((xml.match(/<w:t\b[^>]*>[^<]*<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")).trim();
    const image = attr(xml, "a:blip", "r:embed");
    let logoUrl = "";
    if (image) {
      const rels = await read(path.replace("word/", "word/_rels/") + ".rels");
      const target = rels.match(new RegExp(`<Relationship\\b[^>]*Id="${image}"[^>]*>`))?.[0];
      const file = attr(target, "Relationship", "Target")?.replace(/^\/?(word\/)?/, "word/");
      const type = file?.match(/\.(png|jpe?g|gif)$/i)?.[1].toLowerCase().replace("jpg", "jpeg");
      if (file && type && zip.file(file)) logoUrl = `data:image/${type};base64,${await zip.file(file)!.async("base64")}`;
    }
    if (text || logoUrl) {
      st.header = { enabled: true, leftText: text, rightText: "", logoUrl, showRule: false };
      break;
    }
  }

  const label = name.replace(/\.do[ct]x$/i, "").slice(0, 40) || "Imported";
  return { id: `custom-word-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name: label, isCustom: true, styles: st };
}
