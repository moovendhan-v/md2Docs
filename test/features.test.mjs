import test from "node:test";
import assert from "node:assert/strict";
import { Packer, Document, Paragraph, Header, TextRun, HeadingLevel } from "docx";
import { combineMarkdown } from "../src/lib/combine.ts";
import { parseMarkdown } from "../src/lib/parser.ts";
import { templateFromDocx } from "../src/lib/importDocx.ts";
import { renderCoverPageHtml } from "../src/lib/coverPage.ts";
import { TEMPLATES } from "../src/lib/templates.ts";

test("combining files keeps links, footnotes and page starts apart", () => {
  const out = combineMarkdown([
    { path: "a.md", text: "---\ntitle: x\n---\n# A[^n]\n\n[^n]: first" },
    { path: "docs/b.md", text: "# B[^n]\n\n![p](img/p.png) [w](https://x.test) [t](#b)\n\n```\n![no](img/p.png)\n```\n\n[^n]: second" },
  ]);
  assert.ok(!out.includes("title: x"));
  assert.match(out, /\[\^1-n\]: first[\s\S]*<!-- pagebreak -->[\s\S]*\[\^2-n\]: second/);
  assert.match(out, /!\[p\]\(docs\/img\/p\.png\) \[w\]\(https:\/\/x\.test\) \[t\]\(#b\)/);
  assert.match(out, /!\[no\]\(img\/p\.png\)/);
  assert.equal(parseMarkdown(out).filter((b) => b.pageBreak).length, 1);
});

test("a Word file's fonts, colours and header become a template", async () => {
  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: "Georgia", size: 24 } },
        heading1: { run: { font: "Verdana", size: 40, color: "AA0000" } },
        heading2: { run: { color: "00AA00" } },
      },
    },
    sections: [{
      headers: { default: new Header({ children: [new Paragraph({ children: [new TextRun("Acme & Co")] })] }) },
      children: [new Paragraph({ text: "x", heading: HeadingLevel.HEADING_1 })],
    }],
  });
  const t = await templateFromDocx(await Packer.toBuffer(doc), "House.docx");
  assert.equal(t.name, "House");
  assert.equal(t.styles.page.fontFamily, "'Georgia', sans-serif");
  assert.equal(t.styles.page.fontSize, 12);
  assert.equal(t.styles.title.color, "#AA0000");
  assert.equal(t.styles.heading.color, "#00AA00");
  assert.equal(t.styles.header.leftText, "Acme & Co");
  await assert.rejects(templateFromDocx(new TextEncoder().encode("nope"), "x.docx"));
});

test("the cover page prints only what was typed, escaped", () => {
  for (const template of ["executive", "modern", "academic"]) {
    const html = renderCoverPageHtml({ enabled: true, template, author: "<b>Sam</b>" }, TEMPLATES.boardroom.styles, { title: "Plan" }, {});
    assert.match(html, /Plan/);
    assert.match(html, /&lt;b&gt;Sam/);
    assert.ok(!/Organization|Abstract|Confidential|v1\.0/i.test(html), template);
  }
});
