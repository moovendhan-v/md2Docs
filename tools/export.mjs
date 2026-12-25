/* Exports Markdown files with the same code the VS Code extension runs: its
   webview, in a headless browser. So designed templates (logo, borders,
   watermark), diagrams and math come out as they do in the editor.

   node tools/export.mjs "docs/*.md" [more…]
   Settings (environment): MD2DOCS_FORMATS "docx,pdf,html", MD2DOCS_OUTPUT folder,
   MD2DOCS_TEMPLATE a built-in template name. Needs `vscode-extension/dist` and
   Playwright's Chromium. */
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { register } from "tsx/esm/api";
import { findTemplate, within, TYPES } from "./templateFiles.mjs";

register();
const { parseTemplate } = await import("../src/lib/templateFile.ts");
const { TEMPLATES } = await import("../src/lib/templates.ts");
const { findTemplate: templateKey } = await import("../src/lib/frontMatter.ts");

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "vscode-extension", "dist");
const root = process.cwd();
const output = path.resolve(root, process.env.MD2DOCS_OUTPUT || "md2docs-out");
const formats = (process.env.MD2DOCS_FORMATS || "docx").split(/[\s,]+/).filter(Boolean);
const chosen = process.env.MD2DOCS_TEMPLATE || "";

const fail = (message) => { console.error(`md2docs: ${message}`); process.exit(1); };
if (formats.some((f) => !["docx", "pdf", "html"].includes(f))) fail(`formats must be docx, pdf or html, not "${formats}"`);
if (chosen && !templateKey(chosen, TEMPLATES)) fail(`no built-in template called "${chosen}"`);
if (!fs.existsSync(path.join(dist, "webview.js"))) fail("build the extension first: cd vscode-extension && npm ci && npm run build");

// one pattern per line, so names with spaces work
const patterns = process.argv.slice(2).flatMap((a) => a.split("\n")).map((a) => a.trim()).filter(Boolean);
const files = [...new Set(patterns.flatMap((p) => fs.globSync(p, { cwd: root, exclude: (f) => String(f).includes("node_modules") })))]
  .filter((f) => /\.(md|markdown)$/i.test(f) && within(root, path.resolve(root, f)))
  .sort();
if (!files.length) fail(`no Markdown files match ${patterns.join(" ") || "(nothing given)"}`);

const page = () => `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${fs.readFileSync(path.join(dist, "webview.css"), "utf8")}</style></head>
<body data-mode="preview"><div id="root"></div>
<script>
  window.sent = [];
  window.acquireVsCodeApi = () => ({ postMessage: (m) => window.sent.push(m), getState() {}, setState() {} });
</script>
<script src="/_md2docs.js"></script></body></html>`;

// serves the app, and the checked-out files so relative pictures load
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  const send = (body, type) => { res.writeHead(200, { "content-type": type }); res.end(body); };
  if (url === "/") return send(page(), "text/html");
  if (url === "/_md2docs.js") return send(fs.readFileSync(path.join(dist, "webview.js")), "text/javascript");
  const file = path.join(root, url.replace(/^\/_files\//, ""));
  const type = TYPES[path.extname(file).toLowerCase()];
  if (url.startsWith("/_files/") && type && within(root, file) && fs.existsSync(file)) return send(fs.readFileSync(file), type);
  res.writeHead(404);
  res.end();
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  for (const name of files) {
    const file = path.resolve(root, name);
    const template = findTemplate(file, root);
    if (template) parseTemplate(template.json); // a bad file should stop the run, not be skipped

    const tab = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    tab.on("pageerror", (e) => errors.push(e.message));
    await tab.goto(origin);
    await tab.waitForFunction(() => window.sent.some((m) => m.type === "ready"));

    const post = (message) => tab.evaluate((m) => window.postMessage(m, "*"), message);
    await post({ type: "init", templateKey: chosen ? templateKey(chosen, TEMPLATES) : undefined });
    if (template) await post({ type: "templateFile", json: template.json });
    const folder = path.relative(root, path.dirname(file)).split(path.sep).filter(Boolean).map(encodeURIComponent);
    await post({
      type: "document",
      markdown: fs.readFileSync(file, "utf8"),
      fileName: path.basename(file).replace(/\.(md|markdown)$/i, ""),
      assetBase: `${origin}/_files/${folder.map((f) => `${f}/`).join("")}`,
      reset: true,
    });
    await tab.waitForTimeout(1500);

    for (const format of formats) {
      const id = `${format}-${Date.now()}`;
      await post({ type: "runExport", format, id });
      const done = await (await tab.waitForFunction((id) => window.sent.find((m) => m.type === "exportResult" && m.id === id), id, { timeout: 180000 })).jsonValue();
      if (done.error) throw new Error(`${name}: ${done.error}`);
      const target = path.join(output, path.relative(root, file).replace(/\.(md|markdown)$/i, `.${format}`));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(done.data, "base64"));
      console.log(`${name} → ${path.relative(root, target)}`);
    }
    if (errors.length) throw new Error(`${name}: ${errors[0]}`);
    await tab.close();
  }
} catch (err) {
  console.error(`md2docs: ${err.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
