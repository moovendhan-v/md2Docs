//@ts-nocheck
/* LaTeX → native (editable) Word equations, via KaTeX's MathML output. */
import katex from "katex";
import {
  Math as DocxMath, MathRun, MathFraction, MathSuperScript, MathSubScript,
  MathSubSuperScript, MathRadical, MathSum, MathIntegral,
} from "docx";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== "#") return ENTITIES[e] ?? m;
  return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
});

/* KaTeX output is well formed, so a tiny parser is enough (works in Node too). */
function parseXml(xml) {
  const root = { tag: "root", kids: [], text: "" };
  const stack = [root];
  const re = /<(\/?)([\w-]+)[^>]*?(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[4] !== undefined) top.text += decode(m[4]);
    else if (m[1]) stack.pop();
    else {
      const node = { tag: m[2], kids: [], text: "" };
      top.kids.push(node);
      if (!m[3]) stack.push(node);
    }
  }
  return root;
}

const find = (n, tag) => (n.tag === tag ? n : n.kids.map((k) => find(k, tag)).find(Boolean));
const textOf = (n) => n.text + n.kids.map(textOf).join("");

const NARY = { "∑": MathSum, "∫": MathIntegral };

function row(nodes) {
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const base = n.kids[0];
    const op = base && NARY[textOf(base)];
    if (op && ["msub", "msup", "msubsup", "munder", "mover", "munderover"].includes(n.tag)) {
      const lower = ["msub", "msubsup", "munder", "munderover"].includes(n.tag) ? n.kids[1] : null;
      const upper = n.tag === "msup" || n.tag === "mover" ? n.kids[1] : n.kids[2];
      // the rest of the row is the operand of the sum / integral
      out.push(new op({
        children: row(nodes.slice(i + 1)),
        subScript: lower ? convert(lower) : undefined,
        superScript: upper ? convert(upper) : undefined,
      }));
      break;
    }
    out.push(...convert(n));
  }
  return out;
}

function convert(n) {
  const k = n.kids;
  switch (n.tag) {
    case "annotation": return [];
    case "mi": case "mn": case "mo": case "mtext": {
      const t = textOf(n).replace(/[\u2061-\u2064]/g, "");
      return t ? [new MathRun(n.tag === "mo" && /^[=+−<>≤≥×÷±→≈]$/.test(t) ? ` ${t} ` : t)] : [];
    }
    case "mspace": return [new MathRun(" ")];
    case "mfrac": return [new MathFraction({ numerator: convert(k[0]), denominator: convert(k[1]) })];
    case "msup": case "mover": return [new MathSuperScript({ children: convert(k[0]), superScript: convert(k[1]) })];
    case "msub": case "munder": return [new MathSubScript({ children: convert(k[0]), subScript: convert(k[1]) })];
    case "msubsup": case "munderover":
      return [new MathSubSuperScript({ children: convert(k[0]), subScript: convert(k[1]), superScript: convert(k[2]) })];
    case "msqrt": return [new MathRadical({ children: row(k) })];
    case "mroot": return [new MathRadical({ children: convert(k[0]), degree: convert(k[1]) })];
    case "mtable": return k.flatMap((tr, i) => [...(i ? [new MathRun("; ")] : []), ...tr.kids.flatMap((td, j) => [...(j ? [new MathRun("  ")] : []), ...row(td.kids)])]);
    default: return row(k);
  }
}

/* Returns a docx Math object, or null if the source can't be converted. */
export function latexToDocx(tex) {
  try {
    const xml = katex.renderToString(tex, { output: "mathml", throwOnError: true });
    const semantics = find(parseXml(xml), "math");
    const children = convert(semantics);
    return children.length ? new DocxMath({ children }) : null;
  } catch {
    return null;
  }
}
