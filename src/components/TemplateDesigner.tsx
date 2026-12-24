//@ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDocStore } from "@/store/useDocStore";
import { TEMPLATES } from "@/lib/templates";
import { normalizeStyles } from "@/lib/styles";
import { getPageGeometry, PAGE } from "@/lib/page";
import { newElement, elementBody, elementCss, today } from "@/lib/layers";
import { Type, Image as ImageIcon, Square, Minus, Droplets, Trash2, ArrowUp, ArrowDown, Copy, Layers } from "lucide-react";

const clone = (v) => JSON.parse(JSON.stringify(v));

/* Shrinks a chosen picture so the template stays small enough to store. */
async function readImage(file) {
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  const width = img.naturalWidth || 300;
  const height = img.naturalHeight || 150;
  const fit = Math.min(1, 1600 / Math.max(width, height));
  if (fit === 1 && file.size < 400_000) return { src: url, width, height };
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * fit);
  canvas.height = Math.round(height * fit);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9), width, height };
}

/* Applies on Enter or leaving the field, so limits don't fight half-typed numbers. */
function Num({ label, value, onChange }) {
  const [draft, setDraft] = useState(null);
  const commit = (text) => {
    setDraft(null);
    if (text !== null && text !== "" && Number.isFinite(Number(text))) onChange(Number(text));
  };
  return (
    <label className="flex items-center gap-1.5 text-xs">
      <span className="w-12 shrink-0 text-muted-foreground">{label}</span>
      <input type="number" aria-label={label} className="h-7 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs"
        value={draft ?? Math.round(value * 100) / 100}
        // the stepper buttons and arrow keys report no input type: apply those at once
        onChange={(e) => (e.nativeEvent.inputType ? setDraft(e.target.value) : commit(e.target.value))}
        onBlur={() => commit(draft)} onKeyDown={(e) => e.key === "Enter" && commit(draft)} />
    </label>
  );
}

function Pick({ label, value, options, onChange }) {
  return (
    <label className="flex items-center gap-1.5 text-xs">
      <span className="w-12 shrink-0 text-muted-foreground">{label}</span>
      <select aria-label={label} className="h-7 w-full min-w-0 rounded-md border border-input bg-background px-1 text-xs"
        value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

function Colour({ label, value, onChange }) {
  return (
    <label className="flex items-center gap-1.5 text-xs">
      <span className="w-12 shrink-0 text-muted-foreground">{label}</span>
      <input type="color" aria-label={label} className="h-7 w-12 rounded border border-input bg-background"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const BORDERS = [["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["double", "Double"]];

export default function TemplateDesigner({ open, onOpenChange, template, onSaved }) {
  const saveCustomTemplate = useDocStore((s) => s.saveCustomTemplate);
  const [name, setName] = useState("");
  const [base, setBase] = useState("boardroom");
  const [styles, setStyles] = useState(() => clone(TEMPLATES.boardroom.styles));
  const [elements, setElements] = useState([]);
  const [selected, setSelected] = useState(null); // element id, "content" or null
  const [scale, setScale] = useState(0.7);
  const [error, setError] = useState("");
  const drag = useRef(null);
  const stage = useRef(null);

  useEffect(() => {
    if (!open) return;
    const source = template?.styles ? normalizeStyles(template.styles) : clone(TEMPLATES.boardroom.styles);
    setName(template?.name || "");
    setBase(template?.base || "boardroom");
    setStyles(source);
    setElements(source.elements || []);
    setSelected(null);
    setError("");
    setScale(Math.min(1, Math.max(0.35, (window.innerHeight * 0.92 - 110) / PAGE.height)));
  }, [open, template]);

  const geom = getPageGeometry(styles.page.margin || "normal");
  const content = { x: geom.marginLeft, y: geom.marginTop, w: geom.contentWidth, h: geom.contentHeight };
  const element = elements.find((el) => el.id === selected);

  const setPage = (patch) => setStyles((s) => ({ ...s, page: { ...s.page, ...patch } }));
  const patchElement = (id, patch) => setElements((all) => all.map((el) => (el.id === id ? { ...el, ...patch } : el)));
  /* Moves or resizes the selection, whether it is an element or the text area. */
  const place = (id, box) => {
    if (id !== "content") return patchElement(id, box);
    const next = { ...content, ...box };
    const w = Math.min(PAGE.width - 48, Math.max(200, next.w));
    const x = Math.min(PAGE.width - w, Math.max(0, next.x));
    // moving it down shortens it rather than refusing to move
    const y = Math.min(PAGE.height - 200, Math.max(0, next.y));
    const h = Math.min(PAGE.height - y, Math.max(200, next.h));
    setPage({ margin: { left: x, top: y, right: PAGE.width - x - w, bottom: PAGE.height - y - h } });
  };

  const add = (type, patch) => {
    const el = newElement(type, patch);
    setElements((all) => [...all, el]);
    setSelected(el.id);
  };

  const remove = (id) => {
    setElements((all) => all.filter((el) => el.id !== id));
    if (selected === id) setSelected(null);
  };

  /* One watermark is enough: clicking again selects it. Stacked copies are dropped. */
  const addWatermark = () => {
    const [first, ...extra] = elements.filter((el) => el.watermark);
    if (!first) {
      add("text", { text: "DRAFT", x: 97, y: 500, w: 600, h: 120, fontSize: 72, bold: true, align: "center", opacity: 0.1, rotate: -35, watermark: true });
      return;
    }
    setElements((all) => all.filter((el) => !extra.includes(el)));
    setSelected(first.id);
  };

  const addImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const { src, width, height } = await readImage(file);
      const w = Math.min(width, 160);
      add("image", { src, w, h: Math.round((w * height) / width) });
    } catch {
      setError("Couldn't read that picture.");
    }
  };

  const start = (e, id, mode) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    // finish any field being typed in, then let the arrow keys reach the page
    document.activeElement?.blur?.();
    stage.current?.focus({ preventScroll: true });
    setSelected(id);
    const box = id === "content" ? content : elements.find((el) => el.id === id);
    drag.current = { id, mode, free: e.shiftKey, px: e.clientX, py: e.clientY, box: { x: box.x, y: box.y, w: box.w, h: box.h } };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = Math.round((e.clientX - d.px) / scale);
    const dy = Math.round((e.clientY - d.py) / scale);
    place(d.id, d.mode === "move"
      ? { ...d.box, x: d.box.x + dx, y: d.box.y + dy }
      : resized(d, dx, dy));
  };
  /* Pictures keep their shape unless Shift is held. */
  const resized = (d, dx, dy) => {
    const w = Math.max(2, d.box.w + dx);
    const keep = !d.free && elements.find((el) => el.id === d.id)?.type === "image";
    return { ...d.box, w, h: keep ? Math.round((w * d.box.h) / d.box.w) : Math.max(2, d.box.h + dy) };
  };
  const stop = () => (drag.current = null);

  const onKeyDown = (e) => {
    if (!selected) return;
    const step = e.shiftKey ? 10 : 1;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    const box = selected === "content" ? content : element;
    if (delta && box) {
      e.preventDefault();
      place(selected, { x: box.x + delta[0], y: box.y + delta[1], w: box.w, h: box.h });
    } else if ((e.key === "Delete" || e.key === "Backspace") && element) {
      e.preventDefault();
      remove(element.id);
    }
  };

  const reorder = (by) => setElements((all) => {
    const from = all.findIndex((el) => el.id === selected);
    const to = Math.min(all.length - 1, Math.max(0, from + by));
    const next = [...all];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  });

  const changeBase = (key) => {
    const next = clone(TEMPLATES[key].styles);
    const { margin, borderStyle, borderColor, borderWidth, borderInset } = styles.page;
    Object.assign(next.page, { margin, borderStyle, borderColor, borderWidth, borderInset });
    setBase(key);
    setStyles(next);
  };

  const save = () => {
    const id = template?.id || `custom_${Date.now()}`;
    const config = { id, name: name.trim() || "Untitled Template", base, isCustom: true, styles: { ...styles, elements } };
    try {
      saveCustomTemplate(config);
    } catch {
      setError("There isn't room to save this. Use smaller pictures.");
      return;
    }
    onOpenChange(false);
    onSaved?.(id);
  };

  const meta = { title: "Document title", date: today() };
  const border = styles.page.borderStyle || "none";
  const inset = styles.page.borderInset || 8;
  const handle = (id) => (
    <span data-testid="resize" onPointerDown={(e) => start(e, id, "resize")} onPointerMove={move} onPointerUp={stop}
      style={{ position: "absolute", right: -7, bottom: -7, width: 14, height: 14, background: "#0ea5e9", border: "2px solid #fff", borderRadius: 3, cursor: "nwse-resize", pointerEvents: "auto", touchAction: "none" }} />
  );
  const box = selected === "content" ? content : element;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[94vh] w-[min(1120px,98vw)] max-w-none flex-col gap-3" aria-describedby={undefined}>
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <DialogTitle className="mr-2">Template designer</DialogTitle>
          <Input aria-label="Template name" className="h-8 w-48 text-xs" placeholder="Template name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={() => add("text")}><Type className="h-3.5 w-3.5" /> Text</Button>
          <label className={buttonVariants({ variant: "outline", size: "sm", className: "h-8 cursor-pointer gap-1 text-xs" })}>
            <ImageIcon className="h-3.5 w-3.5" /> Logo / image
            <input type="file" accept="image/*" className="hidden" onChange={addImage} />
          </label>
          <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={() => add("box")}><Square className="h-3.5 w-3.5" /> Border box</Button>
          <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={() => add("line")}><Minus className="h-3.5 w-3.5" /> Line</Button>
          <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={addWatermark}>
            <Droplets className="h-3.5 w-3.5" /> Watermark
          </Button>
          <Button size="sm" className="ml-auto h-8 text-xs" onClick={save}>Save template</Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex min-h-0 flex-1 gap-3">
          <div ref={stage} className="min-w-0 flex-1 overflow-auto rounded-md bg-muted/40 p-3" tabIndex={0} onKeyDown={onKeyDown}>
            <div style={{ width: PAGE.width * scale, height: PAGE.height * scale, margin: "0 auto" }}>
              <div data-testid="canvas" onPointerDown={() => setSelected(null)}
                style={{ position: "relative", width: PAGE.width, height: PAGE.height, transform: `scale(${scale})`, transformOrigin: "top left", background: styles.page.bg || "#fff", overflow: "hidden", boxShadow: "0 10px 30px rgba(0,0,0,.2)" }}>
                {border !== "none" && (
                  <div style={{ position: "absolute", inset, border: `${styles.page.borderWidth || 1}px ${border} ${styles.page.borderColor}`, pointerEvents: "none" }} />
                )}
                {/* text area: your Markdown flows here */}
                <div data-testid="content" onPointerDown={(e) => start(e, "content", "move")} onPointerMove={move} onPointerUp={stop}
                  style={{ position: "absolute", left: content.x, top: content.y, width: content.w, height: content.h, border: `1px dashed ${selected === "content" ? "#0ea5e9" : "#94a3b8"}`, cursor: "move", touchAction: "none", color: "#94a3b8", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", userSelect: "none" }}>
                  Your Markdown goes here
                  {selected === "content" && handle("content")}
                </div>
                {elements.map((el) => (
                  <div key={el.id} data-testid={`el-${el.type}`} onPointerDown={(e) => start(e, el.id, "move")} onPointerMove={move} onPointerUp={stop}
                    style={{ ...styleObject(elementCss(el)), cursor: "move", touchAction: "none", userSelect: "none", outline: el.id === selected ? "2px solid #0ea5e9" : "none", pointerEvents: hollow(el) ? "none" : "auto" }}>
                    {/* an empty box is grabbed by its edges, so things inside stay reachable */}
                    {hollow(el) && EDGES.map((edge, i) => <span key={i} data-testid="edge" style={{ position: "absolute", pointerEvents: "auto", ...edge }} />)}
                    {el.type !== "box" && <div style={{ width: "100%", height: "100%", pointerEvents: "none" }} dangerouslySetInnerHTML={{ __html: elementBody(el, meta) }} />}
                    {el.id === selected && handle(el.id)}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div key={selected || "page"} className="flex w-60 shrink-0 flex-col gap-2 overflow-y-auto pr-1">
            {!selected && (
              <>
                <p className="text-xs font-semibold">Page</p>
                <Pick label="Based on" value={base} onChange={changeBase} options={Object.entries(TEMPLATES).map(([k, t]) => [k, t.name])} />
                <Pick label="Border" value={border} onChange={(v) => setPage({ borderStyle: v })} options={[["none", "None"], ...BORDERS]} />
                {border !== "none" && (
                  <>
                    <Colour label="Colour" value={styles.page.borderColor} onChange={(v) => setPage({ borderColor: v })} />
                    <Num label="Width" value={styles.page.borderWidth || 1} onChange={(v) => setPage({ borderWidth: Math.min(20, Math.max(1, v)) })} />
                    <Num label="Inset" value={inset} onChange={(v) => setPage({ borderInset: Math.min(60, Math.max(0, v)) })} />
                  </>
                )}
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setSelected("content")}>Adjust text area</Button>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Drag things on the page. Arrow keys move by 1px, with Shift by 10px. Text can use {"{{title}}"} and {"{{date}}"}.
                </p>
              </>
            )}

            {box && (
              <>
                <p className="text-xs font-semibold capitalize">{element ? element.type : "Text area"}</p>
                <Num label="Left" value={box.x} onChange={(v) => place(selected, { x: v, y: box.y, w: box.w, h: box.h })} />
                <Num label="Top" value={box.y} onChange={(v) => place(selected, { x: box.x, y: v, w: box.w, h: box.h })} />
                <Num label="Width" value={box.w} onChange={(v) => place(selected, { x: box.x, y: box.y, w: Math.max(1, v), h: box.h })} />
                <Num label="Height" value={box.h} onChange={(v) => place(selected, { x: box.x, y: box.y, w: box.w, h: Math.max(1, v) })} />
              </>
            )}

            {element && (
              <>
                {element.type === "text" && (
                  <>
                    <textarea aria-label="Text" rows={3} className="rounded-md border border-input bg-background p-2 text-xs"
                      value={element.text} onChange={(e) => patchElement(element.id, { text: e.target.value })} />
                    <Num label="Size" value={element.fontSize} onChange={(v) => patchElement(element.id, { fontSize: Math.min(200, Math.max(4, v)) })} />
                    <Colour label="Colour" value={element.color} onChange={(v) => patchElement(element.id, { color: v })} />
                    <Pick label="Align" value={element.align} onChange={(v) => patchElement(element.id, { align: v })} options={[["left", "Left"], ["center", "Centre"], ["right", "Right"]]} />
                    <Pick label="Weight" value={element.bold ? "bold" : "normal"} onChange={(v) => patchElement(element.id, { bold: v === "bold" })} options={[["normal", "Normal"], ["bold", "Bold"]]} />
                  </>
                )}
                {(element.type === "box" || element.type === "line") && (
                  <>
                    <Colour label="Fill" value={element.fill} onChange={(v) => patchElement(element.id, { fill: v })} />
                    {element.fill && element.type === "box" && (
                      <Button variant="ghost" size="sm" className="h-6 text-[11px]" onClick={() => patchElement(element.id, { fill: "" })}>Remove fill</Button>
                    )}
                  </>
                )}
                {element.type === "box" && (
                  <>
                    <Pick label="Border" value={element.borderStyle} onChange={(v) => patchElement(element.id, { borderStyle: v })} options={BORDERS} />
                    <Colour label="Line" value={element.borderColor} onChange={(v) => patchElement(element.id, { borderColor: v })} />
                    <Num label="Thick" value={element.borderWidth} onChange={(v) => patchElement(element.id, { borderWidth: Math.min(60, Math.max(0, v)) })} />
                    <Num label="Corners" value={element.radius} onChange={(v) => patchElement(element.id, { radius: Math.max(0, v) })} />
                  </>
                )}
                <Num label="Opacity" value={Math.round(element.opacity * 100)} onChange={(v) => patchElement(element.id, { opacity: Math.min(100, Math.max(0, v)) / 100 })} />
                <Num label="Rotate" value={element.rotate} onChange={(v) => patchElement(element.id, { rotate: v })} />
                <Pick label="Show on" value={element.pages} onChange={(v) => patchElement(element.id, { pages: v })} options={[["all", "All pages"], ["first", "First page"], ["rest", "Other pages"]]} />
                <div className="flex gap-1">
                  <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Bring forward" title="Bring forward" onClick={() => reorder(1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                  <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Send back" title="Send back" onClick={() => reorder(-1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Duplicate" title="Duplicate" onClick={() => add(element.type, { ...element, id: undefined, x: element.x + 12, y: element.y + 12 })}><Copy className="h-3.5 w-3.5" /></Button>
                  <Button variant="outline" size="icon" className="h-7 w-7 text-destructive" aria-label="Delete" title="Delete" onClick={() => remove(element.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </>
            )}

            {elements.length > 0 && (
              <div className="mt-2 border-t border-border/50 pt-2">
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold"><Layers className="h-3.5 w-3.5" /> Layers ({elements.length})</p>
                <ul aria-label="Layers" className="space-y-0.5">
                  {/* front-most first, like a drawing program */}
                  {[...elements].reverse().map((el) => (
                    <li key={el.id} className={`flex items-center gap-1 rounded-md ${el.id === selected ? "bg-primary/15" : "hover:bg-muted/60"}`}>
                      <button className="min-w-0 flex-1 truncate px-2 py-1 text-left text-xs" onClick={() => setSelected(el.id)}>
                        {layerName(el)}
                      </button>
                      <button className="shrink-0 p-1 text-muted-foreground hover:text-destructive" aria-label={`Delete ${layerName(el)}`} title="Delete" onClick={() => remove(el.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const hollow = (el) => el.type === "box" && !el.fill;
const GRAB = 14;
const EDGES = [
  { left: -GRAB / 2, right: -GRAB / 2, top: -GRAB / 2, height: GRAB },
  { left: -GRAB / 2, right: -GRAB / 2, bottom: -GRAB / 2, height: GRAB },
  { top: -GRAB / 2, bottom: -GRAB / 2, left: -GRAB / 2, width: GRAB },
  { top: -GRAB / 2, bottom: -GRAB / 2, right: -GRAB / 2, width: GRAB },
];

const layerName = (el) => {
  if (el.type === "text") return `${el.watermark ? "Watermark" : "Text"}: ${el.text.slice(0, 24) || "(empty)"}`;
  return { image: "Image", box: "Border box", line: "Line" }[el.type];
};

/* "left:4px;top:2px" → React style object */
const styleObject = (css) =>
  Object.fromEntries(css.split(";").filter(Boolean).map((d) => {
    const i = d.indexOf(":");
    return [d.slice(0, i).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), d.slice(i + 1)];
  }));
