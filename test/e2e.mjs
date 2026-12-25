/* Exports sample documents from the built site and checks them against the
   preview: same page count, searchable PDF text, Word within one page.
   Needs `npm run build`, playwright with Chromium, pdftotext and soffice. */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve("out");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (existsSync(`${file}.html`)) file += ".html"; // as Cloudflare does
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(root, "index.html");
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));

const out = mkdtempSync(path.join(tmpdir(), "md2docs-e2e-"));
const paragraph = "The quick brown fox jumps over the lazy dog while the export keeps every word in place. ".repeat(4);
const samples = {
  short: [["short.md", "# Short\n\nOne paragraph.\n\n- a\n- b\n"]],
  long: [["long.md", "# Long\n\n" + Array.from({ length: 14 }, (_, i) => `## Part ${i + 1}\n\n${paragraph}\n\n| a | b |\n|---|---|\n| 1 | 2 |\n`).join("\n")]],
  combined: [["one.md", "# First file\n\nAlpha."], ["two.md", "# Second file\n\nBravo."]],
};

const browser = await chromium.launch();
const failures = [];
for (const [name, files] of Object.entries(samples)) {
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
    await page.goto(`http://127.0.0.1:${server.address().port}/dashboard`);
    await page.locator('input[accept=".md,.markdown,.txt"]').setInputFiles(
      files.map(([file, text]) => ({ name: file, mimeType: "text/markdown", buffer: Buffer.from(text) })),
    );
    await page.waitForTimeout(4000);
    const pages = await page.locator(".page-content-wrapper").count();

    const save = async (title, ext) => {
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), page.click(`button[title="${title}"]`)]);
      const file = path.join(out, `${name}.${ext}`);
      await download.saveAs(file);
      return file;
    };
    // Word first: the PDF button leaves a dialog open
    const docx = await save("Md2Docs: Save as Word (.docx)", "docx");
    const pdf = await save("Md2Docs: Save as PDF", "pdf");
    const text = execFileSync("pdftotext", [pdf, "-"]).toString();
    const pdfPages = text.split("\f").length - 1;
    execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", path.join(out, "word"), docx]);
    const wordPages = execFileSync("pdftotext", [path.join(out, "word", `${name}.pdf`), "-"]).toString().split("\f").length - 1;

    console.log(`${name}: preview ${pages}, PDF ${pdfPages}, Word ${wordPages}`);
    assert.equal(pdfPages, pages, "PDF page count differs from the preview");
    assert.ok(Math.abs(wordPages - pages) <= 1, "Word page count differs from the preview");
    for (const [, source] of files) {
      const heading = source.match(/^# (.+)$/m)[1];
      assert.ok(text.includes(heading), `PDF text is missing "${heading}"`);
    }
    await page.close();
  } catch (err) {
    failures.push(`${name}: ${err.message}`);
  }
}
await browser.close();
server.close();
writeFileSync(path.join(out, "done"), "");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
