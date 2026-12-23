//@ts-nocheck
/* Browser side of the Word export: turns images, diagrams and the watermark
   into PNG bytes that can be embedded in the .docx. */
import { mermaidSvg } from "./mermaid";
import { fetchAsDataUrl } from "./images";
import { resolveSrc } from "./renderHtml";

const loadImage = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error("image failed to load"));
  img.src = url;
});

function canvasPng(canvas) {
  const b64 = canvas.toDataURL("image/png").split(",")[1];
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/* Draws at 2× for print sharpness; width/height stay in CSS px. */
function raster(img, width, height) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(2, 4000 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return { data: canvasPng(canvas), type: "png", width, height };
}

export function browserAssets({ assetBase = "", contentWidth = 628 } = {}) {
  const cache = new Map();
  return {
    image(src) {
      if (!src) return null;
      if (!cache.has(src)) {
        cache.set(src, (async () => {
          const url = new URL(resolveSrc(src, assetBase), document.baseURI).href;
          const dataUrl = url.startsWith("data:") ? url : await fetchAsDataUrl(url);
          if (!dataUrl) return null;
          const img = await loadImage(dataUrl);
          return raster(img, img.naturalWidth || 300, img.naturalHeight || 150);
        })().catch(() => null));
      }
      return cache.get(src);
    },

    async mermaid(code) {
      const svg = await mermaidSvg(code);
      if (!svg) return null;
      const el = new DOMParser().parseFromString(svg, "text/html").querySelector("svg");
      const box = (el.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
      const ratio = box[2] && box[3] ? box[2] / box[3] : 16 / 9;
      // same box the preview gives a diagram: up to 560 × 360
      let width = Math.min(560, contentWidth);
      let height = width / ratio;
      if (height > 360) { height = 360; width = height * ratio; }
      el.setAttribute("width", width * 2);
      el.setAttribute("height", height * 2);
      el.removeAttribute("style");
      // labels are HTML inside the SVG; without the page's CSS reset they shift
      const reset = el.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "style");
      reset.textContent = "p{margin:0}";
      el.appendChild(reset);
      const xml = new XMLSerializer().serializeToString(el);
      const img = await loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml));
      return raster(img, Math.round(width), Math.round(height));
    },

    async watermark(cfg, fontFamily) {
      const px = ((cfg.fontSize || 52) * 96) / 72;
      const text = String(cfg.text).toUpperCase();
      const angle = ((cfg.angle ?? -35) * Math.PI) / 180;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const font = `bold ${px}px ${fontFamily}`;
      ctx.font = font;
      const w = ctx.measureText(text).width + text.length * px * 0.1;
      const h = px * 1.3;
      const width = Math.ceil(Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle)));
      const height = Math.ceil(Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle)));
      canvas.width = width;
      canvas.height = height;
      ctx.translate(width / 2, height / 2);
      ctx.rotate(angle);
      ctx.font = font;
      ctx.letterSpacing = `${px * 0.1}px`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.globalAlpha = cfg.opacity ?? 0.08;
      ctx.fillStyle = cfg.color || "#000000";
      ctx.fillText(text, 0, 0);
      const fit = Math.min(1, 700 / width);
      return { data: canvasPng(canvas), type: "png", width: Math.round(width * fit), height: Math.round(height * fit) };
    },
  };
}
