/* A link to a repository file: /app?repo=owner/name&file=docs/report.md */
export function readFileLink(search: string): { repo: string; path: string } | null {
  const q = new URLSearchParams(search);
  const repo = q.get("repo") || "";
  const path = q.get("file") || "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/\.(md|markdown)$/i.test(path)) return null;
  if (path.split("/").some((p) => !p || p === "." || p === "..")) return null;
  return { repo, path };
}
