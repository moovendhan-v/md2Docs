//@ts-nocheck
/* Fetch an image as a data URL so canvas-based exports can't be tainted. */

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function tryFetch(url) {
  const res = await fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const dataUrl = blob.size ? await blobToDataUrl(blob) : "";
  if (!/^data:(image\/|application\/octet-stream)/.test(dataUrl)) throw new Error("not an image");
  return dataUrl;
}

export async function fetchAsDataUrl(url) {
  try { return await tryFetch(url); } catch { /* try the CORS proxy */ }
  // Only public web URLs may be handed to the third-party proxy.
  if (!/^https?:\/\/(?!localhost|127\.|10\.|192\.168\.|[^/]*vscode)/i.test(url)) return null;
  try { return await tryFetch(`https://images.weserv.nl/?url=${encodeURIComponent(url)}`); } catch { return null; }
}
