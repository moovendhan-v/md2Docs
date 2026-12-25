//@ts-nocheck
import { useLayoutEffect, useEffect, useMemo, useRef, useState, useCallback, memo } from "react";
import { useDocStore } from "@/store/useDocStore";
import { useViewStyles } from "@/store/viewStyles";
import { useDocMeta } from "@/store/fileSettings";
import { getPageGeometry } from "@/lib/page";
import { baseStyle } from "@/lib/renderHtml";
import { fillMermaid, prepareMermaid } from "@/lib/mermaid";
import { renderCoverPageHtml } from "@/lib/coverPage";
import { layerHtml, today } from "@/lib/layers";
import { paginate } from "@/lib/paginate";
import { getVsCodeApi } from "@/lib/vscode";
import { interpolate, pageLabel } from "@/lib/chrome";
import { Button } from "@/components/ui/button";
import { Plus, Minus, LayoutList, LayoutGrid, Shrink } from "lucide-react";
import { compactHtml } from "@/lib/styles";
import ElementInspector from "@/components/ElementInspector";

/* ── element-type detection from clicked DOM node ───────────────────────────── */

const TABLE_TAGS = new Set(["table", "thead", "tbody", "tr", "td", "th"]);

/** Walk up from `el` and return the first `data-eid` value found on a block ancestor. */
function findBlockEid(el) {
  let node = el;
  while (node && node.tagName) {
    const eid = node.getAttribute?.("data-eid");
    if (eid != null) return eid;
    if (node.classList?.contains("preview-interactive")) break;
    node = node.parentElement;
  }
  return null;
}

function detectElementInfo(target) {
  let el = target;
  while (el && el.tagName) {
    const tag = el.tagName.toLowerCase();

    // Table: walk up to the <table> to get its eid
    if (TABLE_TAGS.has(tag)) {
      let t = el;
      while (t && t.tagName?.toLowerCase() !== "table") t = t.parentElement;
      return { type: "table", eid: t?.getAttribute?.("data-eid") ?? null };
    }

    if (tag === "h1") return { type: "title",      eid: findBlockEid(el) };
    if (["h2","h3","h4","h5","h6"].includes(tag))
                     return { type: "heading",     eid: findBlockEid(el) };
    if (tag === "pre")        return { type: "code",       eid: findBlockEid(el) };
    if (tag === "blockquote") return { type: "blockquote", eid: findBlockEid(el) };
    if (tag === "ul" || tag === "ol")
                              return { type: "list",       eid: findBlockEid(el) };
    if (tag === "li")         return { type: "list",       eid: findBlockEid(el.closest("ul,ol") ?? el) };
    if (tag === "p")          return { type: "paragraph",  eid: findBlockEid(el) };
    if (tag === "hr")         return { type: "hr",         eid: findBlockEid(el) };
    // Inline elements — report their type but eid comes from the containing block
    if (tag === "a")   return { type: "link",  eid: findBlockEid(el) };
    if (tag === "img") return { type: "image", eid: findBlockEid(el) };

    if (tag === "div" && el.getAttribute?.("data-toc") === "true") {
      return { type: "toc", eid: findBlockEid(el) };
    }


    // Stop at wrapper div
    if (tag === "div" && el.classList?.contains("preview-interactive")) break;
    el = el.parentElement;
  }
  return { type: "page", eid: null };
}


/* React 19 rewrites innerHTML whenever the dangerouslySetInnerHTML object is new,
   which would reload images and undo measurements. Keep it stable. */
const Html = memo(function Html({ html, ...props }) {
  const inner = useMemo(() => ({ __html: html }), [html]);
  return <div {...props} dangerouslySetInnerHTML={inner} />;
});

/* ── main component ──────────────────────────────────────────────────────────── */

export default function PagedPreview({ html: source, readOnly = false }) {
  const styles = useViewStyles();
  const pages = useDocStore((s) => s.pages);
  const setPages = useDocStore((s) => s.setPages);
  const canvasLayout = useDocStore((s) => s.canvasLayout);
  const setCanvasLayout = useDocStore((s) => s.setCanvasLayout);
  const docMeta = useDocMeta();
  const customCss = useDocStore((s) => s.customCss);
  const measureRef = useRef(null);
  const [zoom, setZoomValue] = useState(0.5);
  const userZoomed = useRef(false);
  const setZoom = (z) => { userZoomed.current = true; setZoomValue(z); };
  const [mermaidTick, setMermaidTick] = useState(0);

  // inspector state
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectedType, setInspectedType] = useState("page");
  const [inspectedEid, setInspectedEid] = useState(null);
  const [inspectedImage, setInspectedImage] = useState("");

  const geom = getPageGeometry(styles.page.margin || "normal");

  // Page number settings
  const showPageNumbers = styles.page.showPageNumbers !== false;
  const pageNumAlign   = styles.page.pageNumberAlign  || "center";
  const pageNumFormat  = styles.page.pageNumberFormat || "Page X of Y";
  const pageNumColor   = styles.page.pageNumberColor  || "#888888";
  const pageNumSize    = styles.page.pageNumberSize   || 8;

  // Page border
  const borderStyle = styles.page.borderStyle || "none";
  const borderColor = styles.page.borderColor || "#cccccc";
  const borderWidth = styles.page.borderWidth || 1;
  const borderInset = styles.page.borderInset || 8;

  const isHorizontal = canvasLayout === "horizontal";

  const [layoutTick, setLayoutTick] = useState(0);

  const compact = useDocStore((s) => s.compact);
  const setCompact = useDocStore((s) => s.setCompact);
  const html = useMemo(
    () => (compact ? compactHtml(fillMermaid(source)) : fillMermaid(source)),
    [source, mermaidTick, compact]
  );
  useEffect(() => {
    prepareMermaid(source).then((drawn) => drawn && setMermaidTick((t) => t + 1));
  }, [source]);

  /* ResizeObserver to detect image loading and layout shifts in measurement container */
  useEffect(() => {
    const root = measureRef.current;
    if (!root) return;
    const container = root.firstElementChild;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      setLayoutTick((t) => t + 1);
    });
    observer.observe(container);

    const handleLoad = () => setLayoutTick((t) => t + 1);
    const images = container.querySelectorAll("img");
    images.forEach((img) => {
      img.addEventListener("load", handleLoad);
      img.addEventListener("error", handleLoad);
    });

    return () => {
      observer.disconnect();
      images.forEach((img) => {
        img.removeEventListener("load", handleLoad);
        img.removeEventListener("error", handleLoad);
      });
    };
  }, [html]);

  const fileName = useDocStore((s) => s.fileName);

  useLayoutEffect(() => {
    const container = measureRef.current?.firstElementChild;
    if (!container) { setPages([]); return; }

    const footerReserve = showPageNumbers ? 24 : 0;
    const result = paginate(container, geom.contentHeight - footerReserve);

    if (styles.coverPage?.enabled) {
      const coverHtml = renderCoverPageHtml(styles.coverPage, styles, { title: fileName }, geom);
      if (coverHtml) result.unshift(`<div style="height:${geom.contentHeight}px;">${coverHtml}</div>`);
    }

    setPages(result.length ? result : [""]);
  }, [html, styles, fileName, setPages, geom.contentHeight, mermaidTick, showPageNumbers, layoutTick]);

  const wrapperRef = useRef(null);

  /* Fit the page to the available width until the user picks a zoom level. */
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const fit = () => {
      if (userZoomed.current || !el.clientWidth) return;
      setZoomValue(Math.min(1, Math.max(0.2, Math.floor(((el.clientWidth - 64) / geom.width) * 20) / 20)));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, [geom.width]);

  useLayoutEffect(() => {
    if (wrapperRef.current) {
      wrapperRef.current.querySelectorAll(".page-content-wrapper").forEach((el) => {
        el.scrollTop = 0; el.scrollLeft = 0;
      });
    }
  }, [pages]);

  /* ── click-to-inspect ─────────────────────────────────────────────────────── */
  const handleContentClick = useCallback((e) => {
    if (e.target.closest("button")) return;
    // clicking a link jumps to it instead of navigating the app away
    const href = e.target.closest("a")?.getAttribute("href");
    if (href) {
      e.preventDefault();
      if (href.startsWith("#")) wrapperRef.current?.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({ behavior: "smooth" });
      else if (getVsCodeApi()) getVsCodeApi().postMessage({ type: "openLink", href });
      else window.open(href, "_blank", "noopener");
      return;
    }
    if (readOnly) return;
    const { type, eid } = detectElementInfo(e.target);
    setInspectedType(type);
    setInspectedEid(eid);
    setInspectedImage(e.target.tagName === "IMG" ? e.target.getAttribute("src") : "");
    setInspectorOpen(true);
  }, [readOnly]);

  /* ── container dimension maths ────────────────────────────────────────────── */
  const containerHeight = isHorizontal
    ? geom.height * zoom + 80
    : geom.height * pages.length * zoom + (pages.length - 1) * 24 * zoom + 80;

  const containerWidth = isHorizontal
    ? (geom.width * pages.length + (pages.length - 1) * 24) * zoom
    : geom.width * zoom;

  /* ── helpers ──────────────────────────────────────────────────────────────── */
  const getPageLabel = (i) => pageLabel(pageNumFormat, i + 1, pages.length);
  const chromeText = (text, i) => interpolate(text, docMeta || {}, i + 1, pages.length);
  const hasCover = Boolean(styles.coverPage?.enabled);

  const pageNumAlignStyle = { left: "flex-start", center: "center", right: "flex-end" }[pageNumAlign] || "center";



  return (
    <div style={{ position: "relative", display: "flex", flexDirection: "column", width: "100%", height: "100%", minHeight: 0, minWidth: 0, overflow: "hidden" }} className="bg-canvas transition-colors">

      {/* ElementInspector sheet */}
      <ElementInspector
        open={inspectorOpen}
        onOpenChange={setInspectorOpen}
        elementType={inspectedType}
        eid={inspectedEid}
        image={inspectedImage}
      />

      {/* Floating controls bar */}
      <div className="absolute bottom-6 right-6 z-50 flex items-center gap-1 rounded-lg border bg-background/95 p-1 shadow-md backdrop-blur-sm">
        {/* Layout toggle */}
        <Button
          variant={isHorizontal ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7"
          onClick={() => setCanvasLayout(isHorizontal ? "vertical" : "horizontal")}
          title={isHorizontal ? "Switch to vertical layout" : "Switch to horizontal layout"}
        >
          {isHorizontal
            ? <LayoutList className="h-3.5 w-3.5" />
            : <LayoutGrid  className="h-3.5 w-3.5" />}
        </Button>

        <div className="h-4 w-px bg-border mx-0.5" />

        <Button
          variant={compact ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          aria-pressed={compact}
          onClick={() => setCompact(!compact, !readOnly)}
          title="Compact: tighter spacing, fewer pages (also applies to exports)"
        >
          <Shrink className="h-3.5 w-3.5" /> Compact
        </Button>

        <div className="h-4 w-px bg-border mx-0.5" />

        {/* Zoom */}
        <Button variant="ghost" size="icon" className="h-7 w-7"
          onClick={() => setZoom(Math.max(0.2, zoom - 0.1))} aria-label="Zoom out">
          <Minus className="h-3.5 w-3.5" />
        </Button>
        <span className="min-w-[40px] text-center text-xs font-semibold tabular-nums text-foreground">
          {Math.round(zoom * 100)}%
        </span>
        <Button variant="ghost" size="icon" className="h-7 w-7"
          onClick={() => setZoom(Math.min(1.5, zoom + 0.1))} aria-label="Zoom in">
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Scrollable canvas */}
      <div ref={wrapperRef}
        style={{ flex: 1, overflow: "auto", minHeight: 0, minWidth: 0, display: "flex", justifyContent: "center", alignItems: "flex-start" }}
        className="p-8">

        {/* Outer div holds the scaled height/width so scrollbar is correct */}
        <div style={{
          height: `${containerHeight}px`,
          width: `${containerWidth}px`,
          flexShrink: 0,
        }}>
          {/* Inner div is the scaled pages container */}
          <div
            style={{
              display: "flex",
              flexDirection: isHorizontal ? "row" : "column",
              alignItems: isHorizontal ? "flex-start" : "center",
              gap: "24px",
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
              width: isHorizontal
                ? `${geom.width * pages.length + (pages.length - 1) * 24}px`
                : `${geom.width}px`,
              height: isHorizontal
                ? `${geom.height}px`
                : `${geom.height * pages.length + (pages.length - 1) * 24}px`,
            }}
          >
            {pages.map((pageHtml, i) => (
              <div key={i} style={{ position: "relative", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div
                  className="page-content-wrapper shadow-[0_10px_30px_rgba(0,0,0,0.18)] ring-1 ring-black/10"
                  style={{
                    width: geom.width, height: geom.height,
                    padding: `${geom.marginTop}px ${geom.marginRight}px ${showPageNumbers ? Math.max(geom.marginBottom, 32) : geom.marginBottom}px ${geom.marginLeft}px`,
                    boxSizing: "border-box", overflow: "hidden",
                    background: styles.page.bg || "#ffffff",
                    backgroundImage: styles.page.backgroundUrl ? `url(${styles.page.backgroundUrl})` : "none",
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                    position: "relative",
                  }}
                >
                  {/* Restricted page border box */}
                  {borderStyle !== "none" && (
                    <div
                      style={{
                        position: "absolute",
                        top: `${borderInset}px`,
                        left: `${borderInset}px`,
                        right: `${borderInset}px`,
                        bottom: showPageNumbers
                          ? `${Math.max(geom.marginBottom - 8, borderInset + 16)}px`
                          : `${borderInset}px`,
                        border: `${borderWidth}px ${borderStyle} ${borderColor}`,
                        pointerEvents: "none",
                        boxSizing: "border-box",
                        zIndex: 10,
                      }}
                    />
                  )}
                  {/* Template elements: logos, text and boxes placed in the designer */}
                  {styles.elements?.length > 0 && !(hasCover && i === 0) && (
                    <div
                      style={{ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none" }}
                      dangerouslySetInnerHTML={{ __html: layerHtml(styles.elements, i - (hasCover ? 1 : 0), { title: docMeta.fileTitle || fileName, date: docMeta.fileDate || today() }) }}
                    />
                  )}

                  {/* Custom Injected CSS */}
                  {customCss && <style dangerouslySetInnerHTML={{ __html: customCss }} />}

                  {/* Running Header */}
                  {styles.header?.enabled && !(hasCover && i === 0) && (
                    <div
                      style={{
                        position: "absolute",
                        top: 0,
                        left: `${geom.marginLeft}px`,
                        right: `${geom.marginRight}px`,
                        height: `${geom.marginTop - 10}px`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: styles.header.layout === "center" ? "center" : "space-between",
                        flexDirection: styles.header.layout === "logo-right" ? "row-reverse" : "row",
                        gap: "8px",
                        borderBottom: styles.header.showRule !== false ? `1px solid ${borderColor}` : "none",
                        fontSize: "8pt",
                        color: "#888888",
                        fontFamily: styles.page.fontFamily,
                        zIndex: 11,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", maxWidth: "50%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {styles.header.logoUrl && (
                          <img 
                            src={styles.header.logoUrl} 
                            alt="Logo" 
                            style={{ height: "16px", objectFit: "contain" }} 
                          />
                        )}
                        <span>{chromeText(styles.header.leftText ?? "{{title}}", i)}</span>
                      </div>
                      <div style={{ maxWidth: "45%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "right" }}>
                        {chromeText(styles.header.rightText ?? "{{organization}}", i)}
                      </div>
                    </div>
                  )}

                  {/* Running Footer */}
                  {styles.footer?.enabled && !(hasCover && i === 0) && (
                    <div
                      style={{
                        position: "absolute",
                        bottom: 0,
                        left: `${geom.marginLeft}px`,
                        right: `${geom.marginRight}px`,
                        height: `${geom.marginBottom}px`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: styles.footer.layout === "center" ? "center" : "space-between",
                        gap: "8px",
                        ...(styles.footer.bannerColor ? {
                          background: styles.footer.bannerColor,
                          left: 0, right: 0, height: "32px", padding: `0 ${geom.marginRight}px 0 ${geom.marginLeft}px`,
                        } : {}),
                        borderTop: styles.footer.showRule ? `1px solid ${borderColor}` : "none",
                        fontSize: `${pageNumSize}pt`,
                        color: pageNumColor,
                        fontFamily: styles.page.fontFamily,
                        zIndex: 11,
                      }}
                    >
                      <div style={{ fontSize: "7.5pt", color: styles.footer.bannerColor ? styles.footer.textColor || "#ffffff" : "#888888", maxWidth: "45%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {chromeText(styles.footer.leftText ?? "Confidential", i)}
                      </div>
                      <div style={{ marginLeft: styles.footer.layout === "center" ? 0 : "auto", letterSpacing: "0.04em", ...(styles.footer.bannerColor ? { color: styles.footer.textColor || "#ffffff" } : {}) }}>
                        {showPageNumbers ? getPageLabel(i) : chromeText(styles.footer.rightText || "", i)}
                      </div>
                    </div>
                  )}

                  {/* Security / Draft Watermark */}
                  {styles.watermark?.enabled && styles.watermark?.text && (
                    <div
                      style={{
                        position: "absolute",
                        top: "50%",
                        left: "50%",
                        transform: `translate(-50%, -50%) rotate(${styles.watermark.angle ?? -35}deg)`,
                        color: styles.watermark.color || "#000000",
                        opacity: styles.watermark.opacity !== undefined ? styles.watermark.opacity : 0.08,
                        fontSize: `${styles.watermark.fontSize || 52}pt`,
                        fontFamily: styles.page.fontFamily,
                        fontWeight: "bold",
                        textTransform: "uppercase",
                        letterSpacing: "0.1em",
                        whiteSpace: "nowrap",
                        pointerEvents: "none",
                        userSelect: "none",
                        zIndex: 1,
                      }}
                    >
                      {styles.watermark.text}
                    </div>
                  )}

                  {/* Content — interactive for click-to-inspect */}
                  <Html
                    html={pageHtml}
                    className="preview-interactive"
                    style={{ ...styleObj(baseStyle(styles)), position: "relative", zIndex: 2 }}
                    onClick={handleContentClick}
                  />

                  {/* Default Page number footer (when custom footer disabled) */}
                  {showPageNumbers && !styles.footer?.enabled && !(hasCover && i === 0) && (
                    <div style={{
                      position: "absolute", bottom: 0, left: 0, right: 0,
                      height: `${geom.marginBottom}px`,
                      paddingLeft: `${geom.marginLeft}px`, 
                      paddingRight: `${geom.marginRight}px`,
                      display: "flex", alignItems: "center", justifyContent: pageNumAlignStyle,
                      pointerEvents: "none",
                      zIndex: 10,
                    }}>
                      <span style={{
                        color: pageNumColor, fontSize: `${pageNumSize}pt`,
                        fontFamily: styles.page.fontFamily, lineHeight: 1, letterSpacing: "0.04em",
                      }}>
                        {getPageLabel(i)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Page counter label below sheet */}
                <div className="mt-1.5 text-center text-[11px] tracking-widest text-muted-foreground">
                  PAGE {i + 1} / {pages.length}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* Hidden measurement container */}
      <div ref={measureRef} id="md2docs-measure" aria-hidden
        style={{ position: "fixed", left: -20000, top: -20000, width: geom.contentWidth, visibility: "hidden", pointerEvents: "none" }}>
        <Html html={html} style={{ position: "relative", ...styleObj(baseStyle(styles)) }} />
      </div>
    </div>
  );
}

/* "font-size:11pt;color:#111;" → React style object */
function styleObj(css) {
  const o = {};
  css.split(";").forEach((d) => {
    const idx = d.indexOf(":");
    if (idx === -1) return;
    const k = d.slice(0, idx).trim();
    const v = d.slice(idx + 1).trim();
    if (!k) return;
    o[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
  });
  return o;
}
