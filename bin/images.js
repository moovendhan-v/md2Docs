/* PNG / JPEG / GIF embedding for the CLI (no canvas in Node, so no SVG). */
import fs from "fs";
import path from "path";

function dimensions(b) {
  if (b.readUInt32BE(0) === 0x89504e47) return { type: "png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.toString("ascii", 0, 3) === "GIF") return { type: "gif", width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      const marker = b[i + 1];
      if (b[i] === 0xff && marker >= 0xc0 && marker <= 0xc3) return { type: "jpg", height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

export async function nodeImage(src, baseDir) {
  let data;
  if (/^data:/i.test(src)) data = Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
  else if (/^https?:/i.test(src)) {
    const res = await fetch(src, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    data = Buffer.from(await res.arrayBuffer());
  } else data = fs.readFileSync(path.resolve(baseDir, decodeURIComponent(src)));
  const size = data.length > 24 ? dimensions(data) : null;
  return size && { data, ...size };
}
