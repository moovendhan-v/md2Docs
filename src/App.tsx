//@ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { useDocStore } from "@/store/useDocStore";
import { useViewStyles } from "@/store/viewStyles";
import { useFileTemplate } from "@/store/fileSettings";
import { addPicture, isPicture, usePictures } from "@/store/usePictures";
import { TEMPLATES } from "@/lib/templates";
import { parseMarkdown } from "@/lib/parser";
import { blocksToHtml } from "@/lib/renderHtml";
import { buildDocxBlob, buildPdfBlob, buildHtmlBlob, downloadBlob, printDocument, waitForPreview } from "@/lib/exportActions";
import { headingPages } from "@/lib/paginate";
import { getVsCodeApi } from "@/lib/vscode";

import PagedPreview from "@/components/PagedPreview";
import PdfDialog from "@/components/PdfDialog";
import ExportCheck from "@/components/ExportCheck";
import { findProblems } from "@/lib/checks";
import TemplatesDialog from "@/components/TemplatesDialog";
import TemplateGallery from "@/components/TemplateGallery";
import CustomizePanel from "@/components/CustomizePanel";
import { GitHubSidebar, GitHubCrumb, CommitButton, GitHubStatusBar, GitHubDialogs, DiagramButton } from "@/components/GitHubSync";
import { useGitStore, setOnShow } from "@/store/useGitStore";
import { combineMarkdown, byPath } from "@/lib/combine";
import LandingPage from "@/components/LandingPage";
import MarkdownEditor from "@/components/MarkdownEditor";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  FileText, Upload, Download, FileType2, Paintbrush, Type, Sun, Moon, FileUp,
  Bold, Italic, Code, Link2, Table2, Quote, Split, Info, Undo, Redo, LayoutGrid,
  X, PanelLeftOpen, PanelLeftClose, PanelRightOpen, PanelRightClose,
  Sigma, GitBranch, CheckSquare, MessageSquare, Sparkles, Printer, Globe, Copy, Check,
  ChevronDown, Share2,
} from "lucide-react";
import { WordIcon, PdfIcon, HtmlIcon } from "@/components/ExportIcons";
import SaveErrorBar from "@/components/SaveErrorBar";
import ShareDialog from "@/components/ShareDialog";
import SharedView from "@/components/SharedView";
import { readShareToken } from "@/lib/share";
import { frontMatterEnd } from "@/lib/frontMatter";

/* The editor lives at /app; /dashboard is its old address and still works. */
const isEditorPath = () => /^\/(app|dashboard)\/?$/.test(window.location.pathname);

/* A "#share=…" link opens the read-only viewer instead of the editor. */
export default function App({ embedded = "" }) {
  const [shareToken, setShareToken] = useState(() => (embedded ? "" : readShareToken(window.location.hash)));
  useEffect(() => {
    if (embedded) return;
    const onHash = () => setShareToken(readShareToken(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [embedded]);
  return shareToken ? <SharedView token={shareToken} /> : <Editor embedded={embedded} />;
}

function Editor({ embedded }) {
  const markdown = useDocStore((s) => s.markdown);
  const setMarkdown = useDocStore((s) => s.setMarkdown);
  const fileName = useDocStore((s) => s.fileName);
  const setFileName = useDocStore((s) => s.setFileName);
  const templateKey = useDocStore((s) => s.templateKey);
  const setTemplate = useDocStore((s) => s.setTemplate);
  const customTemplates = useDocStore((s) => s.customTemplates);
  const styles = useViewStyles();
  useFileTemplate();
  const elementOverrides = useDocStore((s) => s.elementOverrides);
  const hrPageBreak = useDocStore((s) => s.hrPageBreak);
  const dark = useDocStore((s) => s.dark);
  const setDark = useDocStore((s) => s.setDark);
  const tocOptions = useDocStore((s) => s.tocOptions);
  const pages = useDocStore((s) => s.pages);
  const assetBase = useDocStore((s) => s.assetBase);
  const isVsCode = Boolean(embedded);

  const [view, setView] = useState(() => {
    return isVsCode || isEditorPath() ? "editor" : "landing";
  });
  const [pdfOpen, setPdfOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [leftOpen, setLeftOpen] = useState(!isVsCode);
  const [rightOpen, setRightOpen] = useState(!isVsCode);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBase, setShareBase] = useState("");

  // VS Code's "Share Link" command opens the dialog from outside.
  useEffect(() => {
    const onMessage = ({ data }) => {
      if (data?.type !== "openShare") return;
      setShareBase(data.baseUrl || "");
      setShareOpen(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const fileRef = useRef(null);
  const dragDepth = useRef(0);

  // In VS Code the extension owns the save dialog; in the browser we download.
  const [check, setCheck] = useState(null); // { format, problems }
  const checking = useRef(false);
  const runExport = async (format) => {
    if (checking.current) return;
    checking.current = true;
    let problems = [];
    try {
      await waitForPreview();
      const preview = document.getElementById("md2docs-measure");
      if (preview) problems = await findProblems(preview);
    } catch (err) {
      console.error(err); // a failed check must not block the export
    } finally {
      checking.current = false;
    }
    if (problems.length) setCheck({ format, problems });
    else await exportNow(format);
  };

  const exportNow = async (format) => {
    const vscode = getVsCodeApi();
    if (vscode) { vscode.postMessage({ type: "requestExport", format }); return; }
    if (format === "pdf") { setPdfOpen(true); return; }
    setBusy(format);
    try {
      const blob = await (format === "docx" ? buildDocxBlob() : buildHtmlBlob());
      downloadBlob(blob, `${fileName || "document"}.${format}`);
    } catch (err) {
      console.error(err);
      alert(`Export failed: ${err.message}`);
    } finally {
      setBusy("");
    }
  };

  // Popstate navigation syncing
  useEffect(() => {
    const handlePopState = () => {
      if (!isVsCode) setView(isEditorPath() ? "editor" : "landing");
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigateTo = (newView) => {
    setView(newView);
    const path = newView === "editor" ? "/app" : "/";
    if (window.location.pathname !== path) {
      window.history.pushState(null, "", path);
    }
  };

  // Custom Undo/Redo state
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const historyRef = useRef([markdown]);
  const historyIndexRef = useRef(0);
  const isUndoRedoAction = useRef(false);
  const typingTimer = useRef(null);

  // a repository file starts its own undo history
  useEffect(() => {
    setOnShow((text) => {
      historyRef.current = [text];
      historyIndexRef.current = 0;
      setCanUndo(false);
      setCanRedo(false);
    });
  }, []);

  const newDocument = () => {
    useGitStore.getState().detach();
    setFileName("document");
    setMarkdown("");
    pushHistory("");
  };

  // follow system preference on first load
  useEffect(() => {
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) setDark(true);
  }, [setDark]);

  const blocks = useMemo(() => parseMarkdown(markdown), [markdown]);

  // Build heading→page map from paginated HTML (two-pass: updates after paginator runs)
  const headingPageMap = useMemo(() => headingPages(pages), [pages]);

  const pictureVersion = usePictures((s) => s.version);
  const html = useMemo(
    () => blocksToHtml(blocks, styles, { hrPageBreak, pageMap: headingPageMap, tocOptions, assetBase }, elementOverrides),
    [blocks, styles, hrPageBreak, elementOverrides, headingPageMap, tocOptions, assetBase, pictureVersion]
  );


  const stats = useMemo(() => {
    const cleanMd = markdown.trim();
    const words = cleanMd === "" ? 0 : cleanMd.split(/\s+/).length;
    const chars = markdown.length;
    const minRead = Math.max(1, Math.ceil(words / 200));
    return { words, chars, minRead };
  }, [markdown]);

  // Push to undo/redo history
  const pushHistory = (newVal) => {
    const index = historyIndexRef.current;
    const stack = historyRef.current.slice(0, index + 1);
    if (stack[stack.length - 1] !== newVal) {
      stack.push(newVal);
      if (stack.length > 50) stack.shift();
      historyRef.current = stack;
      historyIndexRef.current = stack.length - 1;
      setCanUndo(true);
      setCanRedo(false);
    }
  };

  const handleUndo = () => {
    const idx = historyIndexRef.current;
    if (idx > 0) {
      isUndoRedoAction.current = true;
      const nextIdx = idx - 1;
      historyIndexRef.current = nextIdx;
      setMarkdown(historyRef.current[nextIdx]);
      setCanUndo(nextIdx > 0);
      setCanRedo(true);
      setTimeout(() => { document.getElementById("md-textarea")?.focus(); }, 30);
    }
  };

  const handleRedo = () => {
    const idx = historyIndexRef.current;
    const stack = historyRef.current;
    if (idx < stack.length - 1) {
      isUndoRedoAction.current = true;
      const nextIdx = idx + 1;
      historyIndexRef.current = nextIdx;
      setMarkdown(stack[nextIdx]);
      setCanUndo(true);
      setCanRedo(nextIdx < stack.length - 1);
      setTimeout(() => { document.getElementById("md-textarea")?.focus(); }, 30);
    }
  };

  const handleKeyDown = (e) => {
    const isMod = e.metaKey || e.ctrlKey;
    if (isMod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) handleRedo(); else handleUndo();
    } else if (isMod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      handleRedo();
    }
  };

  useEffect(() => {
    if (isUndoRedoAction.current) { isUndoRedoAction.current = false; return; }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => { pushHistory(markdown); }, 600);
  }, [markdown]);

  const loadFile = (file) => {
    if (!file) return;
    if (!/\.(md|markdown|txt)$/i.test(file.name)) return;
    useGitStore.getState().detach();
    useDocStore.setState({ assetBase: "" });
    setFileName(file.name.replace(/\.(md|markdown|txt)$/i, ""));
    const reader = new FileReader();
    reader.onload = () => {
      const textVal = String(reader.result);
      setMarkdown(textVal);
      pushHistory(textVal);
    };
    reader.readAsText(file);
  };

  const onUpload = async (e) => {
    const files = Array.from(e.target.files || []).filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
    e.target.value = "";
    if (files.length < 2) return loadFile(files[0]);
    const sources = await Promise.all(files.map(async (f) => ({ path: f.name, text: await f.text() })));
    const text = combineMarkdown(sources.sort(byPath));
    useGitStore.getState().detach();
    setFileName("combined");
    setMarkdown(text);
    pushHistory(text);
  };

  const onDragEnter = (e) => { e.preventDefault(); dragDepth.current++; setDragging(true); };
  const onDragLeave = (e) => { e.preventDefault(); if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } };
  const onDragOver = (e) => e.preventDefault();
  /* Lines that stand on their own, where the cursor is. Never inside the file's settings. */
  const insertBlocks = (made) => {
    const textarea = document.getElementById("md-textarea");
    if (!textarea) return;
    const { value } = textarea;
    const lines = value.split("\n");
    const settings = lines.slice(0, frontMatterEnd(lines) + 1).join("\n").length;
    const start = Math.max(settings, textarea.selectionStart);
    const end = Math.max(settings, textarea.selectionEnd);
    const before = value.slice(0, start);
    const after = value.slice(end);
    const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const added = `${lead}${made.join("\n\n")}\n${after && !after.startsWith("\n") ? "\n" : ""}`;
    const text = before + added + after;
    setMarkdown(text);
    pushHistory(text);
    setTimeout(() => { textarea.focus(); textarea.setSelectionRange(start + added.length, start + added.length); }, 50);
  };

  /* Pasted or dropped pictures go where the cursor is, each on its own line. */
  const insertPictures = async (files) => {
    try {
      const made = [];
      for (const file of files) made.push(await addPicture(file));
      insertBlocks(made);
    } catch (err) {
      alert(err.message);
    }
  };

  const onPaste = (e) => {
    // copied text often carries a picture of itself; keep the text then
    if (e.clipboardData.getData("text/plain")) return;
    const files = Array.from(e.clipboardData.files).filter(isPicture);
    if (!files.length) return;
    e.preventDefault();
    insertPictures(files);
  };

  const onDrop = (e) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    const images = files.filter(isPicture);
    if (images.length) insertPictures(images);
    else loadFile(files[0]);
  };

  const insertMarkdown = (syntax) => {
    const textarea = document.getElementById("md-textarea");
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const before = text.substring(0, start);
    const after = text.substring(end, text.length);
    const selected = text.substring(start, end);
    let replacement = "";
    if (syntax === "bold") replacement = `**${selected || "bold text"}**`;
    else if (syntax === "italic") replacement = `*${selected || "italic text"}*`;
    else if (syntax === "code") replacement = `\`${selected || "code"}\``;
    else if (syntax === "codeblock") replacement = `\n\`\`\`javascript\n${selected || "// code here"}\n\`\`\`\n`;
    else if (syntax === "link") replacement = `[${selected || "link text"}](https://example.com)`;
    else if (syntax === "table") replacement = `\n| Metric | Value |\n|---|---|\n| Item 1 | 100 |\n| Item 2 | 200 |\n`;
    else if (syntax === "quote") replacement = `\n> ${selected || "quote"}\n`;
    else if (syntax === "callout") replacement = `\n> [!NOTE]\n> ${selected || "Important takeaway or notice."}\n\n`;
    else if (syntax === "math") replacement = `\n$$\n${selected || "\\text{Formula} = \\frac{a}{b}"}\n$$\n\n`;
    else if (syntax === "mermaid") replacement = `\n\`\`\`mermaid\ngraph LR\n    A[Start] --> B[Process] --> C[Done]\n\`\`\`\n\n`;
    else if (syntax === "checklist") replacement = `\n- [x] ${selected || "Completed task"}\n- [ ] Pending item\n\n`;
    else if (syntax === "hr") replacement = `\n---\n`;
    const newText = before + replacement + after;
    setMarkdown(newText);
    pushHistory(newText);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + replacement.length, start + replacement.length);
    }, 50);
  };

  const handleTemplateSelectChange = (val) => {
    if (val === "_gallery") setTemplatesOpen(true);
    else setTemplate(val);
  };

  if (view === "landing") {
    return <LandingPage onLaunchEditor={() => navigateTo("editor")} />;
  }

  return (
    <div
      className="relative flex h-screen flex-col bg-background text-foreground transition-colors overflow-hidden"
      onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={onDragOver} onDrop={onDrop}
    >
      {/* Drop overlay */}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-[60] flex items-center justify-center bg-primary/10 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-primary bg-background px-10 py-8 shadow-xl">
            <FileUp className="h-8 w-8 text-primary" />
            <div className="text-sm font-medium">Drop a .md file or a picture</div>
          </div>
        </div>
      )}

      {/* ── Top bar ── */}
      <header className="sticky top-0 z-50 flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-background/80 px-4 py-2.5 backdrop-blur-md shrink-0">
        {/* Logo */}
        {!isVsCode && (
          <>
            {/* Md2Magic puts its app switcher here. */}
            <span data-md2magic-slot="" className="flex shrink-0 items-center empty:hidden" />
            <div
              className="flex items-center gap-1.5 cursor-pointer hover:bg-secondary/60 p-1.5 rounded-lg transition-colors select-none group"
              onClick={() => navigateTo("landing")}
              title="Return to landing page"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-105">
                <FileText className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight">MD → Docs</span>
              <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-bold uppercase tracking-wider scale-90">
                Home
              </span>
            </div>
            <div className="mx-1.5 h-5 w-px bg-border" />
          </>
        )}

        {/* Template & Filename */}
        <div className="flex items-center gap-2 rounded-lg bg-secondary/40 p-1 ring-1 ring-border">
          <Select value={templateKey} onValueChange={handleTemplateSelectChange}>
            <SelectTrigger className="h-7 w-36 border-0 bg-transparent text-xs hover:bg-secondary/60 focus:ring-0 focus:ring-offset-0">
              <Type className="mr-1 h-3.5 w-3.5 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_gallery" className="font-semibold text-primary focus:text-primary">
                <span className="flex items-center gap-1"><LayoutGrid className="h-3 w-3" /> Visual Gallery...</span>
              </SelectItem>
              {Object.entries(TEMPLATES).map(([k, t]) => (
                <SelectItem key={k} value={k}>{t.name}</SelectItem>
              ))}
              {Object.entries(customTemplates).map(([k, t]) => (
                <SelectItem key={k} value={k}>{t.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {!isVsCode && (
            <>
              <div className="h-4 w-px bg-border" />
              <GitHubCrumb>
                <input
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="h-7 w-36 border-0 bg-transparent px-2 text-xs outline-none focus:ring-0 placeholder:text-muted-foreground"
                  placeholder="document"
                  aria-label="File name"
                />
              </GitHubCrumb>
            </>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {!isVsCode && (
            <>
              {/* Left panel toggle */}
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 hover:bg-secondary"
                onClick={() => setLeftOpen((v) => !v)}
                title={leftOpen ? "Hide editor" : "Show editor"}
                aria-label="Toggle editor panel"
              >
                {leftOpen
                  ? <PanelLeftClose className="h-4 w-4" />
                  : <PanelLeftOpen className="h-4 w-4" />}
              </Button>

              {/* Right panel toggle */}
              <Button
                variant={rightOpen ? "secondary" : "outline"}
                size="sm"
                className="h-8 gap-1.5 text-xs border-dashed hover:border-primary/50"
                onClick={() => setRightOpen((v) => !v)}
                aria-label="Toggle design panel"
              >
                <Paintbrush className="h-3.5 w-3.5 text-primary" /> Design
              </Button>

              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Upload
              </Button>
              <input ref={fileRef} type="file" multiple accept=".md,.markdown,.txt" className="hidden" onChange={onUpload} />

              <CommitButton />

              <div className="h-5 w-px bg-border mx-1" />

              <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-secondary" onClick={() => setDark(!dark)} aria-label="Toggle dark mode">
                {dark ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4" />}
              </Button>

              <div className="h-5 w-px bg-border mx-1" />
            </>
          )}

          {isVsCode && (
            <Button
              variant={rightOpen ? "secondary" : "ghost"}
              size="icon"
              className="h-8 w-8"
              onClick={() => setRightOpen((v) => !v)}
              title="Toggle Design Panel"
            >
              <Paintbrush className="h-4 w-4" />
            </Button>
          )}

          <Button
            variant="outline"
            size={isVsCode ? "icon" : "sm"}
            className="h-8 gap-1.5 text-xs"
            title="Md2Docs: Share Link"
            onClick={() => {
              const vscode = getVsCodeApi();
              if (vscode) vscode.postMessage({ type: "requestShare" });
              else setShareOpen(true);
            }}
          >
            <Share2 className="h-3.5 w-3.5" />
            {!isVsCode && "Share"}
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs hover:text-red-500 hover:border-red-200"
            title="Md2Docs: Save as PDF"
            onClick={() => runExport("pdf")}
          >
            <PdfIcon className="h-4 w-4" />
            PDF
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs hover:text-blue-600 hover:border-blue-300"
            title="Md2Docs: Save as Word (.docx)"
            disabled={busy === "docx"}
            onClick={() => runExport("docx")}
          >
            <WordIcon className="h-4 w-4" />
            {isVsCode ? "Word" : "Word (.docx)"}
          </Button>

          {!isVsCode && (
            <div className="relative group">
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2 text-xs gap-1 hover:bg-secondary"
                title="More Export Options"
              >
                <span>More</span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </Button>
              <div className="absolute right-0 top-full mt-1 hidden group-hover:flex group-focus-within:flex flex-col w-48 rounded-xl border border-border/80 bg-background/95 p-1.5 shadow-xl backdrop-blur-md z-50 animate-in fade-in zoom-in-95 duration-100">
                <button
                  type="button"
                  onClick={() => runExport("html")}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-muted text-left transition-colors"
                >
                  <HtmlIcon className="h-4 w-4" />
                  <div className="flex-1">
                    <div className="font-medium">Export HTML</div>
                    <div className="text-[9px] text-muted-foreground">Standalone web page</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => printDocument()}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-muted text-left transition-colors"
                >
                  <Printer className="h-3.5 w-3.5 text-blue-500" />
                  <div className="flex-1">
                    <div className="font-medium">Print Page</div>
                    <div className="text-[9px] text-muted-foreground">Browser print (⌘+P)</div>
                  </div>
                </button>

                <div className="h-px bg-border/60 my-1" />

                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard && window.ClipboardItem) {
                      const blobHtml = new Blob([html], { type: "text/html" });
                      const blobText = new Blob([markdown], { type: "text/plain" });
                      const data = [new ClipboardItem({ "text/html": blobHtml, "text/plain": blobText })];
                      navigator.clipboard.write(data).then(() => {
                        alert("Rich formatted document copied to clipboard! You can paste directly into Google Docs, Notion, or Email.");
                      });
                    } else {
                      navigator.clipboard.writeText(markdown);
                      alert("Markdown copied to clipboard!");
                    }
                  }}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-foreground hover:bg-muted text-left transition-colors"
                >
                  <Copy className="h-3.5 w-3.5 text-emerald-600" />
                  <div className="flex-1">
                    <div className="font-medium">Copy Rich Text</div>
                    <div className="text-[9px] text-muted-foreground">Paste to Docs / Notion</div>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* ── 3-column workspace ── */}
      <div className="flex flex-1 min-h-0 overflow-hidden">

        {!isVsCode && <GitHubSidebar onNew={newDocument} onTemplates={() => setTemplatesOpen(true)} />}

        {/* LEFT SIDEBAR — Editor */}
        <div
          className="flex flex-col border-r bg-background overflow-hidden transition-all duration-300 shrink-0"
          style={{ width: leftOpen ? "340px" : "0px" }}
        >
          <div className="flex items-center justify-between border-b px-4 py-2 bg-muted/10 shrink-0">
            <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Markdown Source</span>
            <Button variant="ghost" size="icon" className="h-5 w-5 rounded hover:bg-secondary" onClick={() => setLeftOpen(false)}>
              <X className="h-3 w-3" />
            </Button>
          </div>

          {/* Editor Toolbar */}
          <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/20 px-2 py-1 select-none shrink-0">
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80 disabled:opacity-30" onClick={handleUndo} disabled={!canUndo} title="Undo (Ctrl+Z)">
              <Undo className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80 disabled:opacity-30" onClick={handleRedo} disabled={!canRedo} title="Redo (Ctrl+Y)">
              <Redo className="h-3.5 w-3.5" />
            </Button>
            <div className="h-4 w-px bg-border mx-1.5" />
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("bold")} title="Bold"><Bold className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("italic")} title="Italic"><Italic className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("code")} title="Inline code"><Code className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("codeblock")} title="Code block"><span className="text-[10px] font-extrabold font-mono">{"{}"}</span></Button>
            <div className="h-4 w-px bg-border mx-1" />
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("link")} title="Link"><Link2 className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("table")} title="Table"><Table2 className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("checklist")} title="Task checklist"><CheckSquare className="h-3.5 w-3.5 text-emerald-600" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("callout")} title="Callout box"><MessageSquare className="h-3.5 w-3.5 text-blue-500" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("math")} title="LaTeX Math Formula"><Sigma className="h-3.5 w-3.5 text-purple-600" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("mermaid")} title="Mermaid Diagram"><GitBranch className="h-3.5 w-3.5 text-cyan-600" /></Button>
            {!isVsCode && <DiagramButton />}
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80" onClick={() => insertMarkdown("quote")} title="Blockquote"><Quote className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded hover:bg-secondary/80 text-primary" onClick={() => insertMarkdown("hr")} title="Page break"><Split className="h-3.5 w-3.5" /></Button>
          </div>

          {/* Syntax-Highlighted Markdown Editor */}
          <div className="flex-1 min-h-0 relative">
            <MarkdownEditor
              id="md-textarea"
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={onPaste}
              placeholder="# Paste your markdown here…"
            />
          </div>


          {/* Stats footer */}
          <div className="flex items-center justify-between border-t bg-muted/20 px-3 py-1.5 text-[10px] text-muted-foreground/80 font-medium select-none shrink-0">
            <span className="flex items-center gap-1"><Info className="h-3 w-3 text-muted-foreground" />{stats.minRead} min read</span>
            <div className="flex gap-3"><span>{stats.words} words</span><span>{stats.chars} chars</span></div>
          </div>
        </div>

        {/* MIDDLE — Document Preview (always fills remaining space) */}
        <div className="flex flex-1 min-w-0 min-h-0 overflow-hidden" style={{ width: "100%", height: "100%" }}>
          <PagedPreview html={html} />
        </div>

        {/* RIGHT SIDEBAR — Design Panel */}
        <div
          className="flex flex-col border-l bg-background overflow-hidden transition-all duration-300 shrink-0"
          style={{ width: rightOpen ? "300px" : "0px" }}
        >
          <div className="flex items-center justify-between border-b px-4 py-2 bg-muted/10 shrink-0">
            <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Design Options</span>
            {!isVsCode && (
              <Button variant="ghost" size="icon" className="h-5 w-5 rounded hover:bg-secondary" onClick={() => setRightOpen(false)}>
                <X className="h-3 w-3" />
              </Button>
            )}
          </div>
          <Tabs defaultValue="templates" className="flex min-h-0 flex-1 flex-col px-4 pt-3 overflow-hidden">
            <TabsList className="w-full h-8 shrink-0">
              <TabsTrigger value="templates" className="flex-1 text-xs py-1">Templates</TabsTrigger>
              <TabsTrigger value="styles" className="flex-1 text-xs py-1">Styles</TabsTrigger>
            </TabsList>
            <TabsContent value="templates" className="min-h-0 flex-1 overflow-y-auto pb-4 pt-1">
              <TemplateGallery />
            </TabsContent>
            <TabsContent value="styles" className="min-h-0 flex-1 overflow-y-auto pb-4 pt-1">
              <CustomizePanel />
            </TabsContent>
          </Tabs>
        </div>

      </div>

      {!isVsCode && <><GitHubStatusBar /><GitHubDialogs onInsert={(line) => insertBlocks([line])} /></>}

      <SaveErrorBar />
      <ExportCheck problems={check?.problems} onClose={() => setCheck(null)} onExport={() => { setCheck(null); exportNow(check.format); }} />
      <ShareDialog open={shareOpen} onOpenChange={setShareOpen} baseUrl={shareBase} />
      <PdfDialog open={pdfOpen} onOpenChange={setPdfOpen} />
      <TemplatesDialog open={templatesOpen} onOpenChange={setTemplatesOpen} />
    </div>
  );
}
