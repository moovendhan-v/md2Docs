/* Diagrams of md2arch, the sister app. It keeps a workspace in one Markdown file (or an
   older `.arch` file) and a picture of each page beside it: shop.md → shop.checkout.svg.
   A document shows the picture; the workspace is where it is changed. */

const PICTURE = /^(.+)\.([a-z0-9-]+)\.svg$/;

/* The workspace a picture was drawn from, when the repository has it. */
export function workspaceOf(picture: string, paths: string[]): string | undefined {
  const stem = picture.match(PICTURE)?.[1];
  return stem && [`${stem}.md`, `${stem}.arch`].find((p) => paths.includes(p));
}

export interface Diagram { picture: string; workspace: string; name: string }

export function diagramsIn(paths: string[]): Diagram[] {
  return paths.flatMap((picture) => {
    const workspace = workspaceOf(picture, paths);
    if (!workspace) return [];
    const words = picture.match(PICTURE)![2].replace(/-/g, " ");
    return [{ picture, workspace, name: words[0].toUpperCase() + words.slice(1) }];
  });
}

/* docs/report.md + docs/architecture/shop.checkout.svg → architecture/shop.checkout.svg */
export function relativePath(from: string, to: string): string {
  const a = from.split("/").slice(0, -1);
  const b = to.split("/");
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => ".."), ...b.slice(same)].map(encodeURIComponent).join("/");
}

/* The title tells the preview and the exports to give it the room a diagram needs. */
export const diagramMarkdown = (file: string, d: Diagram) =>
  `![${d.name}](${relativePath(file, d.picture).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))} "md2arch")`;

/* md2arch beside this site: arch.<suite> under Md2Magic, md2arch.<domain> on its own. */
export function archOrigin(here: { protocol: string; host: string }): string {
  if (/^docs\./.test(here.host)) return `${here.protocol}//${here.host.replace(/^docs\./, "arch.")}`;
  return "https://md2arch.cybertechmind.com";
}

export const archUrl = (origin: string, repo: string, branch: string, d?: { workspace: string; picture: string }) =>
  d ? `${origin}/?${new URLSearchParams({ repo, file: d.workspace, branch, picture: d.picture.split("/").pop()! })}` : `${origin}/`;
