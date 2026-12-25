/* Keeps pasted pictures in this browser, and redraws the preview when they change. */
import { create } from "zustand";
import { pictures } from "@/lib/pictures";
import { loadItem, saveItem } from "@/lib/storage";

const KEY = "md2docs_pictures_v1";
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const MAX_WIDTH = 1600;
const MAX_BYTES = 4 * 1024 * 1024;

export const isPicture = (file: File) => file.type in TYPES;
export const usePictures = create(() => ({ version: 0 }));
const changed = () => usePictures.setState((s) => ({ version: s.version + 1 }));

// nothing is written before this has finished, or it would replace what is stored
const loaded = loadItem(KEY).then((json) => {
  Object.assign(pictures, JSON.parse(json || "{}"), { ...pictures });
  changed();
}).catch(() => {});

const save = () => saveItem(KEY, JSON.stringify(pictures), "your pasted pictures");

const dataUrl = (blob: Blob) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result));
  reader.onerror = fail;
  reader.readAsDataURL(blob);
});

/* Screenshots from large screens are far wider than a page needs. */
async function shrink(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file; // redrawing would stop the animation
  const image = await createImageBitmap(file);
  if (image.width <= MAX_WIDTH) return file;
  const canvas = document.createElement("canvas");
  canvas.width = MAX_WIDTH;
  canvas.height = Math.round((image.height * MAX_WIDTH) / image.width);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob((blob) => done(blob!), file.type, 0.9));
}

/* Stores the picture and returns the Markdown that shows it. */
export async function addPicture(file: File) {
  await loaded;
  const blob = await shrink(file);
  if (blob.size > MAX_BYTES) throw new Error(`${file.name || "That picture"} is over 4 MB.`);
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  const name = [...new Uint8Array(hash)].slice(0, 6).map((n) => n.toString(16).padStart(2, "0")).join("");
  const link = `images/pasted-${name}.${TYPES[blob.type] || TYPES[file.type]}`;
  pictures[link] = await dataUrl(blob);
  changed();
  save();
  // a screenshot's clipboard name is always "image.png", which says nothing
  const alt = file.name.replace(/\.\w+$/, "").replace(/[[\]]/g, "") || "picture";
  return `![${alt === "image" ? "screenshot" : alt}](${link})`;
}

export async function removePictures(links: string[]) {
  await loaded;
  if (!links.some((l) => l in pictures)) return;
  for (const link of links) delete pictures[link];
  changed();
  await save();
}
