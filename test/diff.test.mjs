import test from "node:test";
import assert from "node:assert/strict";
import { diffLines } from "../src/lib/diff.ts";

const show = (a, b) => diffLines(a, b, 1).map((l) => `${l.type}${l.text}`);

test("shows changed lines with the ones around them", () => {
  assert.deepEqual(show("a\nb\nc\nd\ne\nf", "a\nb\nC\nd\ne\nf"), ["@⋯", " b", "-c", "+C", " d", "@⋯"]);
  assert.deepEqual(show("a\nb", "a\nnew\nb"), [" a", "+new", " b"]);
  assert.deepEqual(show("a\nb\nc", "a\nc"), [" a", "-b", " c"]);
});

test("same text has no changes, and Windows line endings don't count", () => {
  assert.deepEqual(show("a\r\nb", "a\nb"), ["@⋯"]);
});
