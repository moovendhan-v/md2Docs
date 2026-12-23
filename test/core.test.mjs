import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Packer } from "docx";
import { parseMarkdown, parseInline, plainText } from "../src/lib/parser.ts";
import { exportDocx, wordFont } from "../src/lib/exportDocx.ts";
import { TEMPLATES, DEFAULT_MD } from "../src/lib/templates.ts";
import { normalizeStyles, compactStyles, compactHtml } from "../src/lib/styles.ts";
import { encodeShare, decodeShare, readShareToken } from "../src/lib/share.ts";
import { blocksToHtml } from "../src/lib/renderHtml.ts";

const xml = async (doc) => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const file = `${fs.mkdtempSync(os.tmpdir() + "/md2docs-")}/t.docx`;
  fs.writeFileSync(file, await Packer.toBuffer(doc));
  return execFileSync("unzip", ["-p", file, "word/document.xml"]).toString();
};

test("inline formatting", () => {
  const find = (md, key) => parseInline(md).find((r) => r[key]);
  assert.equal(find("a ***both*** b", "bold").italic, true);
  assert.equal(find("~~gone~~", "strike").text, "gone");
  assert.equal(find("__bold__", "bold").text, "bold");
  assert.equal(plainText(parseInline("snake_case_name costs $5 and $10")), "snake_case_name costs $5 and $10");
  assert.equal(plainText(parseInline("\\*not italic\\*")), "*not italic*");
  assert.equal(parseInline("`**code**`")[0].text, "**code**");
  const link = parseInline("[**bold** link](https://en.wikipedia.org/wiki/A_(b))")[0];
  assert.deepEqual([link.t, link.bold, link.href], ["link", true, "https://en.wikipedia.org/wiki/A_(b)"]);
});

test("tables with escaped pipes or no outer pipes keep every column", () => {
  const [a, b] = parseMarkdown("| x | y |\n|:--|--:|\n| a \\| b | 2 |\n\nName | Value\n--- | ---\nk | v\n");
  assert.equal(plainText(a.rows[0][0]), "a | b");
  assert.deepEqual(a.alignments, ["left", "right"]);
  assert.deepEqual(b.headers.map(plainText), ["Name", "Value"]);
  assert.deepEqual(b.rows[0].map(plainText), ["k", "v"]);
});

test("nested lists, fences, rules and front matter", () => {
  const [list] = parseMarkdown("- a\n  - b\n    - c\n- [x] d");
  assert.equal(plainText(list.items[0].children.items[0].children.items[0].inline), "c");
  assert.equal(list.items[1].checked, true);
  assert.equal(parseMarkdown("````\n```\ninner\n```\n````")[0].text, "```\ninner\n```");
  assert.equal(parseMarkdown("***")[0].type, "hr");
  assert.equal(parseMarkdown("---\ntitle: x\n---\n# Hi")[0].type, "heading");
  assert.equal(parseMarkdown("text with a | pipe\nnext line").length, 1);
});

test("every built-in template exports the sample document", async () => {
  for (const [key, t] of Object.entries(TEMPLATES)) {
    const doc = await exportDocx(parseMarkdown(DEFAULT_MD), t.styles, key);
    assert.ok((await Packer.toBuffer(doc)).length > 5000, key);
  }
});

test("Word output has native equations, task boxes and real fonts", async () => {
  const md = "# T\n\n$$\n\\frac{a}{b} + \\sum_{i=1}^{n} x_i = \\sqrt{y}\n$$\n\n- [ ] todo";
  const out = await xml(await exportDocx(parseMarkdown(md), TEMPLATES.boardroom.styles));
  assert.match(out, /<m:f>/);
  assert.match(out, /<m:nary>/);
  assert.match(out, /<m:rad>/);
  assert.match(out, /☐/);
  assert.doesNotMatch(out, /\\frac/);
  assert.equal(wordFont("system-ui, -apple-system, sans-serif"), "Arial");
});

test("per-element style overrides reach Word", async () => {
  const out = await xml(await exportDocx(parseMarkdown("plain"), TEMPLATES.boardroom.styles, "t", { overrides: { 0: "color:#ff0000" } }));
  assert.match(out, /FF0000/);
});

test("template-builder settings are translated", () => {
  const st = normalizeStyles({ header: { text: "Acme" }, footer: { bannerColor: "#000" }, watermark: { text: "X" } });
  assert.equal(st.header.leftText, "Acme");
  assert.ok(st.header.enabled && st.footer.enabled && st.watermark.enabled);
});

test("share links round-trip, encrypt and expire", async () => {
  const doc = { n: "notes", m: "# Hi\n\n**there**", s: TEMPLATES.sunset.styles, dl: true, exp: Date.now() + 60000 };
  const plain = await encodeShare(doc);
  const opened = await decodeShare(readShareToken(`https://x.test/#share=${plain}`));
  assert.equal(opened.markdown, doc.m);
  assert.equal(opened.allowDownload, true);

  const locked = await encodeShare(doc, "s3cret");
  await assert.rejects(decodeShare(locked), { code: "password" });
  await assert.rejects(decodeShare(locked, "nope"), { code: "wrong-password" });
  assert.equal((await decodeShare(locked, "s3cret")).markdown, doc.m);

  await assert.rejects(decodeShare(await encodeShare({ ...doc, exp: 1 })), { code: "expired" });
  await assert.rejects(decodeShare(plain.slice(0, 20)), { code: "invalid" });
});

test("a crafted link cannot break out of style attributes", async () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const opened = await decodeShare(await encodeShare({ m: "```\na\n```", s: { code: { bg: evil, color: evil } }, o: { 0: evil } }));
  const html = blocksToHtml(parseMarkdown(opened.markdown), opened.styles, {}, opened.elementOverrides);
  assert.doesNotMatch(html, /<img/);
});

test("compact mode tightens styles without changing the original", async () => {
  const original = TEMPLATES.boardroom.styles;
  const before = JSON.stringify(original);
  const tight = compactStyles(original);
  assert.equal(JSON.stringify(original), before);
  assert.ok(tight.page.fontSize < original.page.fontSize);
  assert.ok(tight.page.margin.top < 75);
  assert.equal(compactHtml("margin:16pt 0 6pt 0;padding:10pt;"), "margin:8pt 0 3pt 0;padding:10pt;");
  assert.match(await xml(await exportDocx(parseMarkdown("# a\n\n## b"), tight)), /w:before="160"/);
});

test("share links remember compact mode", async () => {
  assert.equal((await decodeShare(await encodeShare({ m: "x", c: true }))).compact, true);
});
