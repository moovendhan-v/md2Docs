/* The template builder saves header / footer / watermark in its own shape.
   Translate to what the preview and exporters read; also fixes saved templates. */
export function normalizeStyles(source: any) {
  const st = JSON.parse(JSON.stringify(source));
  const { header, footer, watermark } = st;
  if (watermark?.text && watermark.enabled === undefined) watermark.enabled = true;
  if (header && header.enabled === undefined && (header.text || header.logoUrl)) {
    Object.assign(header, { enabled: true, leftText: header.text || "", rightText: "", showRule: Boolean(header.borderBottom) });
  }
  if (footer && footer.enabled === undefined && (footer.text || footer.bannerColor)) {
    Object.assign(footer, { enabled: true, leftText: footer.text || "", rightText: "" });
  }
  return st;
}
