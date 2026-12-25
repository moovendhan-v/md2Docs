/* Which lines differ between two versions of a text. */

export interface DiffLine {
  type: " " | "+" | "-" | "@"; // "@" stands for unchanged lines left out
  text: string;
}

const MAX_CELLS = 4_000_000; // beyond this a rewrite is shown as one block

export function diffLines(before: string, after: string, context = 3): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;

  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const middle: DiffLine[] = [];
  const out = (type: DiffLine["type"], text: string) => middle.push({ type, text });

  if (x.length * y.length > MAX_CELLS) {
    x.forEach((t) => out("-", t));
    y.forEach((t) => out("+", t));
  } else {
    // longest common subsequence, filled from the end so it can be walked forwards
    const width = y.length + 1;
    const lcs = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        lcs[i * width + j] = x[i] === y[j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { out(" ", x[i]); i++; j++; }
      else if (i < x.length && (j === y.length || lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) out("-", x[i++]);
      else out("+", y[j++]);
    }
  }

  const all: DiffLine[] = [
    ...a.slice(0, start).map((text) => ({ type: " " as const, text })),
    ...middle,
    ...a.slice(a.length - end).map((text) => ({ type: " " as const, text })),
  ];
  // keep only the unchanged lines near a change
  const near = new Uint8Array(all.length);
  all.forEach((line, i) => {
    if (line.type !== " ") near.fill(1, Math.max(0, i - context), i + context + 1);
  });
  return all.flatMap((line, i) => (near[i] ? [line] : i === 0 || near[i - 1] ? [{ type: "@" as const, text: "⋯" }] : []));
}
