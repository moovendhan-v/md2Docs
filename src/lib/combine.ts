/* Joins several Markdown files into one document, each starting a new page. */

export interface SourceFile {
  /* path relative to the folder the combined document belongs to */
  path: string;
  text: string;
}

export const byPath = (a: { path: string }, b: { path: string }) =>
  a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" });

const isRelative = (url: string) => !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url);

function rebase(url: string, folder: string) {
  if (!folder || !isRelative(url)) return url;
  const parts: string[] = [];
  for (const part of `${folder}/${url}`.split("/")) {
    if (part === "." || part === "") continue;
    if (part === ".." && parts.length && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

/* Changes prose only; fenced code blocks and inline code are left as written. */
const outsideCode = (text: string, change: (prose: string) => string) =>
  text
    .split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$|`[^`\n]*`)/m)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join("");

export function combineMarkdown(files: SourceFile[]) {
  return files
    .map(({ path, text }, i) => {
      const folder = path.split("/").slice(0, -1).map(encodeURI).join("/");
      const body = text.replace(/\r\n/g, "\n").replace(/^---\n(?=[\w-]+\s*:)[\s\S]*?\n(---|\.\.\.)[ \t]*\n/, "");
      return outsideCode(body, (prose) =>
        prose
          // footnote names only have to be unique within their own file
          .replace(/\[\^([^\]]+)\]/g, `[^${i + 1}-$1]`)
          .replace(/(\]\(\s*<?)([^)\s>]+)/g, (_, open, url) => open + rebase(url, folder))
          .replace(/(<img\b[^>]*?\bsrc=["'])([^"']+)/gi, (_, open, url) => open + rebase(url, folder)),
      ).trim();
    })
    .join("\n\n<!-- pagebreak -->\n\n");
}
