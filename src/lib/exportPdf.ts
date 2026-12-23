//@ts-nocheck
/* The PDF is a picture of the preview: each on-screen page is cloned (at 100%
   zoom) and captured, so the two cannot drift apart. Invisible text goes on top. */
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { fetchAsDataUrl } from "./images";
import { addTextLayer } from "./pdfText";

/* Copies of the preview's page nodes, parked off screen. */
export function clonePages(host) {
  return Array.from(document.querySelectorAll(".page-content-wrapper")).map((page) => {
    const copy = page.cloneNode(true);
    copy.classList.remove("shadow-[0_10px_30px_rgba(0,0,0,0.18)]", "ring-1", "ring-black/10");
    host.appendChild(copy);
    return copy;
  });
}

export function offscreenHost() {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-40000px;top:0;pointer-events:none;";
  document.body.appendChild(host);
  return host;
}

export async function inlineImages(root) {
  await Promise.all(Array.from(root.querySelectorAll("img")).map(async (img) => {
    if (img.src.startsWith("data:")) return;
    const data = await fetchAsDataUrl(img.src);
    if (!data) return;
    img.src = data;
    await img.decode().catch(() => {});
  }));
}

/* html2canvas can't size mermaid's fluid SVGs, so swap each for a fixed-size image. */
export async function freezeSvgs(root) {
  await Promise.all(Array.from(root.querySelectorAll(".mermaid-diagram svg")).map(async (svg) => {
    const { width, height } = svg.getBoundingClientRect();
    if (!width || !height) return;
    const copy = svg.cloneNode(true);
    copy.setAttribute("width", String(width));
    copy.setAttribute("height", String(height));
    copy.setAttribute("style", "max-width:none");
    const reset = document.createElementNS("http://www.w3.org/2000/svg", "style");
    reset.textContent = "p{margin:0}";
    copy.appendChild(reset);
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    img.style.cssText = `display:block;margin:0 auto;width:${width}px;height:${height}px;`;
    await img.decode().catch(() => {});
    svg.replaceWith(img);
  }));
}

export async function capture(node, background) {
  // html2canvas measures font baselines with a probe <img> appended to <body>.
  // Tailwind makes images block-level, which makes it draw all text too low.
  const fix = document.createElement("style");
  fix.textContent = "body > div > img { display:inline-block !important; }";
  document.head.appendChild(fix);
  try {
    return await html2canvas(node, {
      scale: 2,
      backgroundColor: background === "transparent" ? null : background || "#ffffff",
      logging: false,
      useCORS: true,
      imageTimeout: 8000,
    });
  } finally {
    fix.remove();
  }
}

export async function renderPdf(styles) {
  const host = offscreenHost();
  try {
    const pages = clonePages(host);
    if (!pages.length) throw new Error("Nothing to export yet");
    await inlineImages(host);
    await freezeSvgs(host);

    const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();

    const idToPage = {};
    pages.forEach((page, i) => page.querySelectorAll("[id]").forEach((el) => { idToPage[el.id] = i + 1; }));

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const canvas = await capture(page, styles.page.bg);
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, pw, ph);
      addTextLayer(pdf, page);

      // clickable links on top of the picture
      const box = page.getBoundingClientRect();
      const sx = pw / box.width;
      const sy = ph / box.height;
      for (const link of page.querySelectorAll("a[href]")) {
        const href = link.getAttribute("href");
        const rect = link.getBoundingClientRect();
        if (!href || !rect.width || !rect.height) continue;
        const at = [(rect.left - box.left) * sx, (rect.top - box.top) * sy, rect.width * sx, rect.height * sy];
        if (href.startsWith("#")) {
          const target = idToPage[href.slice(1)];
          if (target) pdf.link(...at, { pageNumber: target });
        } else {
          pdf.link(...at, { url: link.href });
        }
      }
    }
    return pdf.output("blob");
  } finally {
    host.remove();
  }
}
