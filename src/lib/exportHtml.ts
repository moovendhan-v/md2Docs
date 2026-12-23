//@ts-nocheck
/* Standalone HTML: the preview pages themselves (diagrams already drawn, images
   inlined) with the KaTeX stylesheet and fonts embedded. */
import { clonePages, offscreenHost, inlineImages } from "./exportPdf";
import { esc } from "./renderHtml";

async function fontDataUrl(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  } catch { return null; }
}

/* KaTeX rules and fonts from the running app, so formulas work offline. */
async function katexCss() {
  const rules = [];
  for (const sheet of document.styleSheets) {
    let list;
    try { list = sheet.cssRules; } catch { continue; } // cross-origin sheet
    for (const rule of list) {
      if (!/katex/i.test(rule.cssText)) continue;
      let css = rule.cssText;
      if (css.startsWith("@font-face")) {
        const woff2 = css.match(/url\("?([^")]*(?:\.woff2|font\/woff2)[^")]*)"?\)/)?.[1];
        if (!woff2) continue;
        const data = woff2.startsWith("data:") ? woff2 : await fontDataUrl(new URL(woff2, sheet.href || location.href).href);
        if (!data) continue;
        css = css.replace(/src:[^;]*(;base64,[^;]*)?[^;]*;/, `src: url(${data}) format("woff2");`);
      }
      rules.push(css);
    }
  }
  return rules.join("\n");
}

export async function exportStandaloneHtml(title = "document") {
  const host = offscreenHost();
  let body;
  try {
    clonePages(host);
    await inlineImages(host);
    body = host.innerHTML;
  } finally {
    host.remove();
  }

  const mathCss = body.includes('class="katex') ? await katexCss() : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<style>${mathCss}</style>
<style>
  body { margin:0; padding:24px; background:#f1f5f9; }
  .page-content-wrapper { margin:0 auto 24px; box-shadow:0 4px 16px rgba(0,0,0,.1); }
  h1,h2,h3,h4,h5,h6,p,pre,blockquote,figure { margin:0; }
  *,*::before,*::after { box-sizing:border-box; }
  ul,ol { padding:0; }
  table { border-collapse:collapse; }
  img,svg { max-width:100%; }
  @page { size:A4; margin:0; }
  @media print {
    body { padding:0; background:none; }
    .page-content-wrapper { margin:0; box-shadow:none; break-after:page; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  }
</style>
</head>
<body>
${body}
</body>
</html>`;
}
