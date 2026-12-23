/* Invisible text laid over each page picture, so the PDF can be searched,
   selected and copied while looking exactly as before. */
import type { jsPDF } from "jspdf";

/* jsPDF's built-in fonts only cover Windows-1252; other scripts are left out. */
const UNSUPPORTED = /[^\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g;

/* Consecutive words of a text node that sit on the same line. */
function lines(node: Text) {
  const out: { text: string; rect: DOMRect }[] = [];
  const range = document.createRange();
  let start = -1, end = 0, top = 0;
  const flush = () => {
    if (start < 0) return;
    range.setStart(node, start);
    range.setEnd(node, end);
    out.push({ text: node.data.slice(start, end), rect: range.getBoundingClientRect() });
    start = -1;
  };
  for (const word of node.data.matchAll(/\S+/g)) {
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const rect = range.getBoundingClientRect();
    if (start >= 0 && Math.abs(rect.top - top) > rect.height / 2) flush();
    if (start < 0) { start = word.index; top = rect.top; }
    end = word.index + word[0].length;
  }
  flush();
  return out;
}

export function addTextLayer(pdf: jsPDF, page: Element) {
  const box = page.getBoundingClientRect();
  const sx = pdf.internal.pageSize.getWidth() / box.width;
  const sy = pdf.internal.pageSize.getHeight() / box.height;
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  pdf.setFont("helvetica", "normal");

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    // KaTeX keeps a hidden MathML twin of every formula
    if (!parent || parent.closest("style, script, .katex-mathml")) continue;
    if (getComputedStyle(parent).visibility === "hidden") continue;

    for (const { text, rect } of lines(node)) {
      const clean = text.replace(/\s+/g, " ").replace(UNSUPPORTED, "");
      if (!clean.trim() || !rect.width) continue;
      pdf.setFontSize(rect.height * sy * 0.8);
      const natural = pdf.getTextWidth(clean);
      if (!natural) continue;
      pdf.text(clean, (rect.left - box.left) * sx, (rect.top - box.top + rect.height / 2) * sy, {
        baseline: "middle",
        renderingMode: "invisible",
        horizontalScale: (rect.width * sx) / natural,
      });
    }
  }
}
