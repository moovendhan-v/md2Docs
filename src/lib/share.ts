/* Share links: the document and its design are compressed into the URL itself
   (after #, so it is never sent to any server). Optional password = AES-GCM. */
import { TEMPLATES } from "./templates";
import { normalizeStyles } from "./styles";

export const DEFAULT_SHARE_BASE = "https://md2docs.cybertechmind.com/";
const MAX_BYTES = 5 * 1024 * 1024; // refuse "zip bombs"
const ITERATIONS = 310_000;

export const EXPIRY_OPTIONS = [
  { label: "1 hour", ms: 3600e3 },
  { label: "24 hours", ms: 86400e3 },
  { label: "7 days", ms: 7 * 86400e3 },
  { label: "30 days", ms: 30 * 86400e3 },
  { label: "Never", ms: 0 },
];

export class ShareError extends Error {
  constructor(public code: "password" | "wrong-password" | "expired" | "invalid", message: string) {
    super(message);
  }
}

const toBase64Url = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromBase64Url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function pipe(bytes: Uint8Array, transform: any, limit = Infinity) {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(transform).getReader() as ReadableStreamDefaultReader<any>;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) throw new ShareError("invalid", "This shared document is too large to open.");
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

async function aesKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: ITERATIONS, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}

export async function encodeShare(doc: any, password = "") {
  let bytes = await pipe(new TextEncoder().encode(JSON.stringify(doc)), new CompressionStream("deflate-raw"));
  if (!password) return `p.${toBase64Url(bytes)}`;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(password, salt), bytes as BufferSource));
  bytes = new Uint8Array([...salt, ...iv]);
  const out = new Uint8Array(bytes.length + sealed.length);
  out.set(bytes);
  out.set(sealed, bytes.length);
  return `e.${toBase64Url(out)}`;
}

/* A link is untrusted input, and style values are written into style="…". */
const cleanCss = (v: any): any => {
  if (typeof v === "string") return v.replace(/"/g, "'").replace(/[<>]/g, "");
  if (Array.isArray(v)) return v.map(cleanCss);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanCss(x)]));
  return v;
};

export async function decodeShare(token: string, password = "") {
  const invalid = () => new ShareError("invalid", "This link is incomplete or damaged. Ask for it again.");
  const [, kind, data] = token.match(/^([pe])\.([A-Za-z0-9_-]+)$/) || [];
  if (!kind) throw invalid();
  let doc: any;
  try {
    let bytes = fromBase64Url(data);
    if (kind === "e") {
      if (!password) throw new ShareError("password", "This document is password protected.");
      const key = await aesKey(password, bytes.subarray(0, 16));
      try {
        bytes = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(16, 28) }, key, bytes.subarray(28)));
      } catch {
        throw new ShareError("wrong-password", "Wrong password.");
      }
    }
    doc = JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream("deflate-raw"), MAX_BYTES)));
  } catch (err) {
    throw err instanceof ShareError ? err : invalid();
  }
  if (typeof doc?.m !== "string") throw invalid();
  if (doc.exp && Date.now() > doc.exp) throw new ShareError("expired", "This link has expired.");
  return {
    markdown: doc.m as string,
    fileName: String(doc.n || "document").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 80) || "document",
    // a template that leaves a whole group out gets the default group
    styles: normalizeStyles({ ...TEMPLATES.boardroom.styles, ...cleanCss(doc.s || {}) }),
    elementOverrides: cleanCss(doc.o || {}),
    documentMeta: doc.meta || {},
    tocOptions: doc.toc || {},
    hrPageBreak: Boolean(doc.hr),
    compact: Boolean(doc.c),
    allowDownload: Boolean(doc.dl),
    expiresAt: Number(doc.exp) || 0,
  };
}

/* "#share=…" from a location hash or a pasted link. */
export function readShareToken(text = "") {
  let value = text.trim();
  try { value = decodeURIComponent(value); } catch { /* keep as typed */ }
  return value.match(/(?:^|[#&?])share=([pe]\.[A-Za-z0-9_-]+)/)?.[1] || "";
}

/* Images stored next to the file are not part of the link. */
export const localImageCount = (markdown: string) =>
  [...markdown.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]+src=["']([^"']+)/g)]
    .filter((m) => !/^(https?:|data:|\/\/)/i.test(m[1] || m[2])).length;
