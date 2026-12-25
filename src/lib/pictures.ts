/* Pictures pasted into the editor. The Markdown only holds a short link such as
   images/pasted-1a2b3c4d5e6f.png; the bytes are looked up here. */

export const pictures: Record<string, string> = {}; // link → data URL

const LINK = /images\/pasted-[0-9a-f]{12}\.(?:png|jpg|gif|webp)/g;
export const pictureLinks = (markdown = "") => [...new Set(markdown.match(LINK) || [])];

/* For a share link, which has no folder to hold the pictures. */
export const inlinePictures = (markdown = "") => markdown.replace(LINK, (link) => pictures[link] || link);
