import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFrontMatter } from "../src/lib/frontMatter.ts";
import { parseMarkdown } from "../src/lib/parser.ts";

test("the example that AI tools learn from does what it says", () => {
  const text = readFileSync(new URL("../public/llms-full.txt", import.meta.url), "utf8");
  const example = /^````md\n([\s\S]*?)^````$/m.exec(text)[1];
  assert.deepEqual(parseFrontMatter(example), { meta: { title: "Payments runbook" }, cover: true });
  const kinds = parseMarkdown(example).map((b) => (b.pageBreak ? "break" : b.type));
  assert.deepEqual(kinds, ["heading", "toc", "heading", "callout", "list", "break", "heading", "table"]);
});
