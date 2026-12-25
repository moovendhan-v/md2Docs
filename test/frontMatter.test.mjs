import test from "node:test";
import assert from "node:assert/strict";
import { parseFrontMatter, findTemplate } from "../src/lib/frontMatter.ts";
import { parseMarkdown } from "../src/lib/parser.ts";

test("reads the file's details and keeps them out of the body", () => {
  const md = '---\ntitle: "Q1: Report"\nOrganisation: Acme\ntags:\n  - a\ntemplate: editorial\ncover: yes\n---\n\nHello\n';
  assert.deepEqual(parseFrontMatter(md), { meta: { title: "Q1: Report", organization: "Acme" }, template: "editorial", cover: true });
  assert.ok(!JSON.stringify(parseMarkdown(md)).includes("Acme"));
});

test("a rule at the top of a file is not front matter", () => {
  assert.deepEqual(parseFrontMatter("---\n\ntitle: no\n---\n"), { meta: {} });
  assert.deepEqual(parseFrontMatter("---\ntitle: never closed\n"), { meta: {} });
});

test("templates are found by key or name", () => {
  const custom = { "custom-1": { name: "Acme Brand" } };
  assert.equal(findTemplate("acme brand", custom), "custom-1");
  assert.equal(findTemplate("Editorial", custom, { editorial: { name: "Editorial" } }), "editorial");
  assert.equal(findTemplate("nope", custom), undefined);
});
