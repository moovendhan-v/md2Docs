//@ts-nocheck
/**
 * Cover Page Generator for MD → Docs.
 * Supports Executive, Modern Tech, and Academic layout presets.
 */

export interface CoverPageConfig {
  enabled: boolean;
  template: "executive" | "modern" | "academic";
  title?: string;
  subtitle?: string;
  author?: string;
  organization?: string;
  date?: string;
  version?: string;
  abstract?: string;
}

export function renderCoverPageHtml(
  config: CoverPageConfig,
  styles: any,
  meta: { title?: string; author?: string; organization?: string; date?: string },
  geom: { width: number; height: number; marginTop: number; marginBottom: number; marginLeft: number; marginRight: number }
): string {
  if (!config || !config.enabled) return "";

  // only what was typed is printed; nothing is made up to fill the page
  const title = config.title || meta.title || "Untitled";
  const subtitle = config.subtitle || "";
  const author = config.author || "";
  const organization = config.organization || "";
  const date = config.date || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const version = config.version || "";
  const abstract = config.abstract || "";

  const text = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const [safeTitle, safeSubtitle, safeAuthor, safeOrg, safeDate, safeVersion, safeAbstract] =
    [title, subtitle, author, organization, date, version, abstract].map(text);

  const fontFamily = styles.page?.fontFamily || "system-ui, -apple-system, sans-serif";
  const primaryColor = styles.title?.color || "#0284c7";
  const textColor = styles.page?.textColor || "#1e293b";

  const show = (value: string, html: string) => (value ? html : "");
  const small = "font-size:9.5pt;color:#64748b;";
  const summary = show(abstract, `<p style="font-size:10.5pt;line-height:1.6;margin:24pt 0 0 0;padding:12pt 14pt;background:rgba(128,128,128,0.08);border-left:4px solid ${primaryColor};text-align:left;">${safeAbstract}</p>`);
  const heading = (size: number) =>
    `<div style="font-size:${size}pt;line-height:1.15;font-weight:800;margin:0 0 12pt 0;">${safeTitle}</div>` +
    show(subtitle, `<div style="font-size:14pt;line-height:1.4;color:#64748b;">${safeSubtitle}</div>`);
  const who = show(author, `<div style="font-weight:700;">${safeAuthor}</div>`) + show(organization, `<div style="${small}">${safeOrg}</div>`);
  const when = `<div style="${small}">${safeDate}</div>` + show(version, `<div style="${small}">${safeVersion}</div>`);
  const base = `display:flex;flex-direction:column;justify-content:space-between;height:100%;box-sizing:border-box;padding:24pt 16pt;font-family:${fontFamily};color:${textColor};`;

  if (config.template === "academic") {
    return `<div class="cover-page" style="${base}align-items:center;text-align:center;">
      <div style="${small}text-transform:uppercase;letter-spacing:0.1em;">${safeOrg}</div>
      <div>${heading(28)}${show(author, `<div style="margin-top:28pt;font-weight:600;">${safeAuthor}</div>`)}${summary}</div>
      <div style="width:100%;border-top:1px solid #cbd5e1;padding-top:12pt;">${when}</div>
    </div>`;
  }
  const top = config.template === "modern"
    ? `<div style="border-bottom:2px solid ${primaryColor};padding-bottom:12pt;font-weight:700;color:${primaryColor};min-height:14pt;">${safeOrg}</div>`
    : `<div style="border-left:6px solid ${primaryColor};height:48pt;"></div>`;
  return `<div class="cover-page" style="${base}">
    ${top}
    <div style="color:${config.template === "modern" ? textColor : primaryColor};">${heading(config.template === "modern" ? 32 : 34)}<div style="color:${textColor};">${summary}</div></div>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16pt;border-top:2px solid #cbd5e1;padding-top:14pt;">
      <div>${who}</div><div style="text-align:right;">${when}</div>
    </div>
  </div>`;
}
