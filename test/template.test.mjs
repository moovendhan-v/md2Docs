import test from "node:test";
import assert from "node:assert/strict";
import { cleanElements, layerHtml } from "../src/lib/layers.ts";
import { parseTemplate, templateToJson } from "../src/lib/templateFile.ts";
import { compactStyles } from "../src/lib/styles.ts";

test("a short template file only changes what it says", () => {
  const t = parseTemplate(JSON.stringify({
    name: "Acme",
    page: { borderStyle: "solid", borderColor: "#0f3460" },
    margin: { top: 160, bottom: 75, left: 83, right: 83 },
    elements: [{ type: "text", text: "Acme {{title}}", x: 40, y: 50, pages: "first" }],
  }));
  assert.equal(t.styles.page.borderStyle, "solid");
  assert.ok(t.styles.page.fontSize);
  assert.equal(t.styles.page.margin.top, 160);
  assert.equal(compactStyles(t.styles).page.margin.top, 160);
  assert.match(layerHtml(t.styles.elements, 0, { title: "Plan" }), /top:50px[\s\S]*Acme Plan/);
  assert.equal(layerHtml(t.styles.elements, 1), "");
  assert.deepEqual(parseTemplate(templateToJson(t)).styles, t.styles);
  assert.throws(() => parseTemplate("{nope"), /valid JSON/);
});

test("nothing in a template file can inject markup or load from the web", () => {
  const [img, text] = cleanElements([
    { type: "image", src: "https://tracker.test/x.png", id: '"><script>' },
    { type: "text", text: "<img src=x onerror=alert(1)>", color: 'red" onmouseover="x', fontFamily: 'a";background:url(//x)' },
    { type: "script" },
  ]);
  assert.equal(img.src, "");
  assert.ok(!/[<>"]/.test(img.id));
  const html = layerHtml([img, text], 0);
  assert.ok(!html.includes("<img src=x") && !html.includes("onmouseover") && !html.includes("url("));
  assert.equal(cleanElements([{ type: "image", src: 'data:image/png;base64,AA" onload="x' }])[0].src, "");
});
