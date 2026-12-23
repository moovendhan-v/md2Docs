//@ts-nocheck
/* Everything that turns the current document into a file. The web buttons and
   the VS Code extension both go through here. */
import { Packer } from "docx";
import { useDocStore } from "@/store/useDocStore";
import { viewStyles } from "@/store/viewStyles";
import { parseMarkdown } from "./parser";
import { getPageGeometry } from "./page";
import { headingPages } from "./paginate";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Resolves once the preview has drawn its diagrams, loaded its images and paginated. */
export async function waitForPreview(timeout = 20000) {
  const started = Date.now();
  await sleep(100);
  await document.fonts?.ready;
  while (Date.now() - started < timeout) {
    const root = document.getElementById("md2docs-measure");
    const busy = !root ||
      root.querySelector(".mermaid-diagram:not(.rendered)") ||
      Array.from(root.querySelectorAll("img")).some((i) => !i.complete) ||
      !useDocStore.getState().pages.length;
    if (!busy) break;
    await sleep(150);
  }
  await sleep(300);
}

export async function buildDocxBlob() {
  await waitForPreview();
  const [{ exportDocx }, { browserAssets }, { capture, offscreenHost, clonePages }] = await Promise.all([
    import("./exportDocx"), import("./docxAssets"), import("./exportPdf"),
  ]);
  const s = { ...useDocStore.getState(), styles: viewStyles() };
  const geom = getPageGeometry(s.styles.page.margin || "normal");
  const assets = browserAssets({ assetBase: s.assetBase, contentWidth: geom.contentWidth });

  if (s.styles.coverPage?.enabled) {
    const host = offscreenHost();
    try {
      const canvas = await capture(clonePages(host)[0], s.styles.page.bg);
      const b64 = canvas.toDataURL("image/png").split(",")[1];
      assets.cover = { data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), type: "png" };
    } finally {
      host.remove();
    }
  }

  const doc = await exportDocx(parseMarkdown(s.markdown), s.styles, s.fileName, {
    hrPageBreak: s.hrPageBreak,
    documentMeta: s.documentMeta,
    tocOptions: s.tocOptions,
    pageMap: headingPages(s.pages),
    overrides: s.elementOverrides,
    assets,
  });
  return Packer.toBlob(doc);
}

export async function buildPdfBlob() {
  await waitForPreview();
  const { renderPdf } = await import("./exportPdf");
  return renderPdf(viewStyles());
}

export async function buildHtmlBlob() {
  await waitForPreview();
  const { exportStandaloneHtml } = await import("./exportHtml");
  return new Blob([await exportStandaloneHtml(useDocStore.getState().fileName)], { type: "text/html" });
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function printDocument() {
  const html = await (await buildHtmlBlob()).text();
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
  frame.onload = () => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
