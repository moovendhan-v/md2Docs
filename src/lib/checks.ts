/* What would come out wrong in an exported file, read from the drawn preview. */

export interface Problem {
  text: string;
  /* what to look for in the Markdown, to show where it is */
  find?: string;
}

const loads = (img: HTMLImageElement) => Promise.race([
  img.decode().then(() => true, () => false),
  new Promise<boolean>((done) => setTimeout(() => done(false), 10000)),
]);

const decode = (s: string) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

export async function findProblems(root: Element): Promise<Problem[]> {
  const found = new Map<string, Problem>();
  const add = (text: string, find?: string) => found.set(text, { text, find });

  const images = Array.from(root.querySelectorAll("img"));
  const ok = await Promise.all(images.map(loads));
  images.forEach((img, i) => {
    if (ok[i]) return;
    const src = img.getAttribute("src") || "";
    const name = src.startsWith("data:") ? "" : decode(src.split(/[?#]/)[0].split("/").pop() || "");
    add(`Picture didn't load: ${name || img.alt || "unnamed"}`, name || undefined);
  });

  for (const a of Array.from(root.querySelectorAll('a[href^="#"]'))) {
    const id = decode(a.getAttribute("href")!.slice(1));
    if (!id || root.querySelector(`[id="${CSS.escape(id)}"], a[name="${CSS.escape(id)}"]`)) continue;
    if (id.startsWith("fn-")) add(`Footnote [${id.slice(3)}] has no text`, `[^${id.slice(3)}]`);
    else add(`Link goes to a heading that doesn't exist: #${id}`, `#${id}`);
  }

  for (const el of Array.from(root.querySelectorAll(".mermaid-diagram"))) {
    const first = (el.getAttribute("data-mermaid") || "").trim().split("\n")[0];
    if (el.querySelector(".mermaid-error")) add(`Diagram can't be drawn: ${first}`, first);
    else if (!el.classList.contains("rendered")) add(`Diagram is still drawing: ${first}`, first);
  }

  for (const el of Array.from(root.querySelectorAll(".katex-error"))) {
    add(`Formula has an error: ${el.textContent!.slice(0, 60)}`, el.textContent!);
  }
  return [...found.values()];
}
