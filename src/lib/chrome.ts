/* Running header / footer / page-number text, shared by preview and Word export. */

export function interpolate(str = "", meta: any = {}, page = 1, total = 1) {
  return str
    .replace(/{{page}}/gi, String(page))
    .replace(/{{totalPages}}/gi, String(total))
    .replace(/{{(title|docTitle)}}/gi, meta.title || "Document")
    .replace(/{{author}}/gi, meta.author || "")
    .replace(/{{(organization|org)}}/gi, meta.organization || "")
    .replace(/{{date}}/gi, meta.date || new Date().toLocaleDateString())
    .replace(/{{version}}/gi, meta.version || "");
}

export function pageLabel(format: string, page: number | string, total: number | string) {
  switch (format) {
    case "X / Y": return `${page} / ${total}`;
    case "X": return `${page}`;
    case "— X —": return `— ${page} —`;
    default: return `Page ${page} of ${total}`;
  }
}
