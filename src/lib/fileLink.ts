/* A link to a repository file: /app?repo=owner/name&file=docs/report.md */
export function readFileLink(search: string): { repo: string; path: string } | null {
  const q = new URLSearchParams(search);
  const repo = q.get("repo") || "";
  const path = q.get("file") || "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/\.(md|markdown)$/i.test(path)) return null;
  if (path.split("/").some((p) => !p || p === "." || p === "..")) return null;
  return { repo, path };
}

/* A link to something new: /app?repo=owner/name starts a document in that repository,
   and &diagram=docs/architecture/shop.checkout.svg puts that md2arch diagram in it. */
export function readNewLink(search: string): { repo: string; diagram?: string } | null {
  const q = new URLSearchParams(search);
  const repo = q.get("repo") || "";
  const diagram = q.get("diagram") || undefined;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || q.has("file") || (diagram && !/\.svg$/i.test(diagram))) return null;
  return { repo, diagram };
}

/* docs/report.md, or docs/report-2.md when that is taken. */
export function freePath(name: string, taken: (path: string) => boolean): string {
  const slug = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "document";
  let path = `docs/${slug}.md`;
  for (let n = 2; taken(path); n++) path = `docs/${slug}-${n}.md`;
  return path;
}
