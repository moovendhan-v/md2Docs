import { create } from "zustand";
import { TEMPLATES, DEFAULT_MD } from "@/lib/templates";
import { normalizeStyles } from "@/lib/styles";
import { loadItem, saveItem } from "@/lib/storage";

const clone = (o: any) => JSON.parse(JSON.stringify(o));

const TEMPLATES_KEY = "md2docs_custom_templates_v1";
let templatesLoaded: Promise<boolean> = Promise.resolve(true);
/* Never before the stored ones are read, or they would be overwritten. */
const persistTemplates = () =>
  templatesLoaded.then((ok) => ok && saveItem(TEMPLATES_KEY, JSON.stringify(useDocStore.getState().customTemplates), "your templates"));

export interface TocOptions {
  enabled: boolean;
  title: string;
  style: "dotted" | "lines" | "plain";
  maxDepth: number;
  insertAtTop: boolean;
}

export interface DocumentMeta {
  title: string;
  subtitle: string;
  author: string;
  organization: string;
  date: string;
  version: string;
  logoUrl: string;
}

export interface DocStore {
  markdown: string;
  fileName: string;
  templateKey: string;
  styles: any;
  elementOverrides: Record<string, string>;
  pages: string[];
  dark: boolean;
  hrPageBreak: boolean;
  canvasLayout: "vertical" | "horizontal";
  tocOptions: TocOptions;
  customTemplates: Record<string, any>;
  documentMeta: DocumentMeta;
  customCss: string;
  assetBase: string; // base URL for relative image paths (VS Code)
  compact: boolean;
  cover: any;
  setCover: (patch: any, remember?: boolean) => void;
  setCompact: (compact: boolean, remember?: boolean) => void;

  loadCustomTemplates: () => void;
  saveCustomTemplate: (template: any) => void;
  deleteCustomTemplate: (id: string) => void;
  setMarkdown: (markdown: string) => void;
  setFileName: (fileName: string) => void;
  setPages: (pages: string[]) => void;
  setHrPageBreak: (hrPageBreak: boolean) => void;
  setCanvasLayout: (canvasLayout: "vertical" | "horizontal") => void;
  setTemplate: (templateKey: string) => void;
  updateStyle: (group: string, key: string, value: any) => void;
  resetStyles: () => void;
  setDark: (dark: boolean) => void;
  setElementOverride: (eid: string, inlineStyle: string) => void;
  clearElementOverride: (eid: string) => void;
  updateTocOption: (key: keyof TocOptions | string, value: any) => void;
  setDocumentMeta: (meta: Partial<DocumentMeta>) => void;
  setCustomCss: (css: string) => void;
}

const NO_COVER = { enabled: false, template: "executive" };

function storedCover() {
  try {
    return { ...NO_COVER, ...JSON.parse(localStorage.getItem("md2docs_cover") || "{}") };
  } catch {
    return NO_COVER;
  }
}

export const useDocStore = create<DocStore>((set, get) => ({
  markdown: DEFAULT_MD,
  fileName: "document",
  templateKey: "boardroom",
  styles: clone(TEMPLATES.boardroom.styles),
  elementOverrides: {},  // { [eid]: { inlineStyle: "color:#f00;font-size:18pt;" } }
  pages: [],             // paginated HTML, kept in sync by PagedPreview
  dark: false,
  hrPageBreak: false,
  canvasLayout: "vertical",  // "vertical" | "horizontal"
  customCss: "",
  assetBase: "",
  compact: typeof localStorage !== "undefined" && localStorage.getItem("md2docs_compact") === "1",
  cover: storedCover(),
  setCover: (patch, remember = true) => {
    const cover = { ...get().cover, ...patch };
    if (remember) try { localStorage.setItem("md2docs_cover", JSON.stringify(cover)); } catch { /* private mode */ }
    set({ cover });
  },
  setCompact: (compact, remember = true) => {
    if (remember) try { localStorage.setItem("md2docs_compact", compact ? "1" : "0"); } catch { /* private mode */ }
    set({ compact });
  },

  documentMeta: {
    title: "Technical Design & Architecture Proposal",
    subtitle: "Cloud-Native Infrastructure & API Specification",
    author: "Engineering Team",
    organization: "CyberTech Mind",
    date: new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
    version: "v1.0.0",
    logoUrl: "",
  },

  // Table of Contents options
  tocOptions: {
    enabled: false,       // show TOC (also triggered by [TOC] marker)
    title: "Table of Contents",
    style: "dotted",      // "dotted" | "lines" | "plain"
    maxDepth: 3,          // 1 | 2 | 3
    insertAtTop: false,   // auto-prepend TOC before first heading
  },

  customTemplates: {}, // { [id]: TemplateConfig }

  loadCustomTemplates: () => {
    templatesLoaded = loadItem(TEMPLATES_KEY).then((stored) => {
      if (stored) set((state) => ({ customTemplates: { ...JSON.parse(stored), ...state.customTemplates } }));
      return true;
    }).catch((e) => {
      console.error("Failed to load custom templates", e);
      return false;
    });
  },

  saveCustomTemplate: (template) => {
    set((state) => ({ customTemplates: { ...state.customTemplates, [template.id]: template } }));
    persistTemplates();
  },

  deleteCustomTemplate: (id) => {
    templatesLoaded.then(() => {
      set((state) => {
        const updated = { ...state.customTemplates };
        delete updated[id];
        return { customTemplates: updated };
      });
      persistTemplates();
    });
  },

  setMarkdown: (markdown) => set({ markdown }),
  setFileName: (fileName) => set({ fileName }),
  setPages: (pages) => set({ pages }),
  setHrPageBreak: (hrPageBreak) => set({ hrPageBreak }),
  setCanvasLayout: (canvasLayout) => set({ canvasLayout }),
  setCustomCss: (customCss) => set({ customCss }),
  setDocumentMeta: (meta) =>
    set((state) => ({
      documentMeta: { ...state.documentMeta, ...meta },
    })),
  setTemplate: (templateKey) => {
    const state = get();
    const source = state.customTemplates[templateKey] || TEMPLATES[templateKey];
    if (source) {
      set({ templateKey, styles: normalizeStyles(source.styles), elementOverrides: {} });
    }
  },
  updateStyle: (group, key, value) =>
    set({ styles: { ...get().styles, [group]: { ...get().styles[group], [key]: value } } }),
  resetStyles: () => {
    const state = get();
    const source = state.customTemplates[state.templateKey] || TEMPLATES[state.templateKey];
    if (source) {
      set({ styles: normalizeStyles(source.styles), elementOverrides: {} });
    }
  },
  setDark: (dark) => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", dark);
    }
    set({ dark });
  },

  /* Per-element inline style override (CSS string fragment) */
  setElementOverride: (eid, inlineStyle) =>
    set((state) => ({
      elementOverrides: { ...state.elementOverrides, [eid]: inlineStyle },
    })),
  clearElementOverride: (eid) =>
    set((state) => {
      const next = { ...state.elementOverrides };
      delete next[eid];
      return { elementOverrides: next };
    }),

  updateTocOption: (key, value) =>
    set((state) => ({
      tocOptions: { ...state.tocOptions, [key]: value },
    })),
}));

// Initialize custom templates from localStorage on load
if (typeof window !== "undefined") {
  useDocStore.getState().loadCustomTemplates();
}


