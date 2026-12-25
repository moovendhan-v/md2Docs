/* The md2docs.template.json that applies to a Markdown file: the nearest one in
   its folder or above, no higher than `root`, with its pictures embedded. */
import fs from "node:fs";
import path from "node:path";

export const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };

export const within = (root, file) => !path.relative(root, file).startsWith("..") && !path.isAbsolute(path.relative(root, file));

export function findTemplate(markdownFile, root) {
  for (let dir = path.dirname(markdownFile); within(root, dir); dir = path.dirname(dir)) {
    const file = path.join(dir, "md2docs.template.json");
    if (fs.existsSync(file)) return { file, json: embed(file) };
    if (dir === path.dirname(dir)) break;
  }
}

function embed(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const dir = path.dirname(file);
  for (const el of data.elements || data.styles?.elements || []) {
    if (el?.type !== "image" || typeof el.src !== "string" || /^[a-z]+:/i.test(el.src)) continue;
    const picture = path.resolve(dir, el.src);
    const type = TYPES[path.extname(picture).toLowerCase()];
    if (!type || !within(dir, picture) || !fs.existsSync(picture)) throw new Error(`${file}: picture "${el.src}" not found beside the template`);
    el.src = `data:${type};base64,${fs.readFileSync(picture).toString("base64")}`;
  }
  return JSON.stringify(data);
}
