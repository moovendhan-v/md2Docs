import test from "node:test";
import assert from "node:assert/strict";
import { freePath, readFileLink, readNewLink } from "../src/lib/fileLink.ts";
import { archOrigin, archUrl, diagramMarkdown, diagramsIn, workspaceOf } from "../src/lib/md2arch.ts";
import { parseInline } from "../src/lib/parser.ts";
import { blocksToHtml } from "../src/lib/renderHtml.ts";
import { parseMarkdown } from "../src/lib/parser.ts";
import { normalizeStyles } from "../src/lib/styles.ts";

test("a link names a Markdown file of a repository, and nothing else", () => {
  assert.deepEqual(readFileLink("?github=1&repo=ada/notes&file=docs/a%20b.md"), { repo: "ada/notes", path: "docs/a b.md" });
  for (const bad of ["", "?repo=ada&file=a.md", "?repo=ada/notes", "?repo=ada/notes&file=../a.md", "?repo=ada/notes&file=/a.md", "?repo=ada/notes&file=a.svg"]) assert.equal(readFileLink(bad), null, bad);
});

test("md2arch's pictures are told apart by the workspace beside them", () => {
  const paths = ["docs/architecture/shop.md", "docs/architecture/shop.check-out.svg", "old.arch", "old.flow.svg", "logo.svg", "x.dark.svg"];
  assert.deepEqual(diagramsIn(paths).map((d) => [d.name, d.workspace]), [["Check out", "docs/architecture/shop.md"], ["Flow", "old.arch"]]);
  assert.equal(workspaceOf("x.dark.svg", paths), undefined);
});

test("an inserted diagram is a normal picture line, relative to the document", () => {
  const d = { name: "Flow", picture: "docs/architecture/my shop.flow.svg", workspace: "docs/architecture/my shop.md" };
  assert.equal(diagramMarkdown("docs/reports/q3.md", d), '![Flow](../architecture/my%20shop.flow.svg "md2arch")');
  assert.equal(diagramMarkdown("readme.md", d), '![Flow](docs/architecture/my%20shop.flow.svg "md2arch")');
});

test("a diagram gets more room than a picture", () => {
  assert.deepEqual(parseInline('![A](a.svg "md2arch")'), [{ t: "image", text: "A", src: "a.svg", diagram: true }]);
  assert.deepEqual(parseInline('![A](a.svg "Other")'), [{ t: "image", text: "A", src: "a.svg" }]);
  const html = (md) => blocksToHtml(parseMarkdown(md), normalizeStyles({}));
  assert.match(html('![A](a.svg "md2arch")'), /max-height:480px/);
  assert.match(html("![A](a.svg)"), /max-height:220px/);
});

test("editing a diagram stays within the suite", () => {
  assert.equal(archOrigin({ protocol: "https:", host: "docs.md2magic.example.com" }), "https://arch.md2magic.example.com");
  assert.equal(archOrigin({ protocol: "https:", host: "md2docs.cybertechmind.com" }), "https://md2arch.cybertechmind.com");
  const url = new URL(archUrl("https://x.dev", "ada/notes", "main", { workspace: "a b.md", picture: "a b.flow.svg" }));
  assert.deepEqual(Object.fromEntries(url.searchParams), { repo: "ada/notes", file: "a b.md", branch: "main", picture: "a b.flow.svg" });
});

test("a link can start a document in a repository, with a diagram", () => {
  assert.deepEqual(readNewLink("?github=1&repo=ada/notes"), { repo: "ada/notes", diagram: undefined });
  assert.equal(readNewLink("?repo=ada/notes&diagram=docs/a.x.svg").diagram, "docs/a.x.svg");
  for (const other of ["", "?repo=ada", "?repo=ada/notes&file=a.md", "?repo=ada/notes&diagram=a.md"]) assert.equal(readNewLink(other), null, other);
  assert.equal(freePath("Check out!", () => false), "docs/check-out.md");
  assert.equal(freePath("", (p) => ["docs/document.md", "docs/document-2.md"].includes(p)), "docs/document-3.md");
});
