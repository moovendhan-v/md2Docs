/* A template as a JSON file, to keep in a repository and share. Only what
   differs from the base design has to be written. */
import { TEMPLATES } from "./templates";
import { normalizeStyles } from "./styles";

export const TEMPLATE_FILE = "md2docs.template.json";

/* These values are written into style="…". */
const clean = (v: any): any => {
  if (typeof v === "string") return v.replace(/"/g, "'").replace(/[<>]/g, "");
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
  return v;
};

export function parseTemplate(json: string) {
  let data: any;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("The template file is not valid JSON");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("That is not a template file");

  const base = Object.hasOwn(TEMPLATES, data.base) ? data.base : "boardroom";
  const styles: any = JSON.parse(JSON.stringify(TEMPLATES[base].styles));
  const { elements, ...groups } = data.styles || data;
  for (const key of ["page", "title", "heading", "table", "code", "blockquote", "link", "callout", "watermark", "header", "footer"]) {
    if (groups[key] && typeof groups[key] === "object") styles[key] = { ...styles[key], ...clean(groups[key]) };
  }
  if (data.margin) styles.page.margin = data.margin;
  styles.elements = data.elements || elements || [];

  const name = String(data.name || "Custom template").slice(0, 60);
  return {
    id: `custom-file-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    name,
    isCustom: true,
    base,
    styles: normalizeStyles(styles),
  };
}

export const templateToJson = (template: { name: string; base?: string; styles: any }) =>
  JSON.stringify({ md2docsTemplate: 1, name: template.name, base: template.base || "boardroom", styles: template.styles }, null, 2) + "\n";
