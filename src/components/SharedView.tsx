//@ts-nocheck
/* What someone sees when they open a share link: the same paginated preview, read-only. */
import { useEffect, useMemo, useState } from "react";
import { useDocStore } from "@/store/useDocStore";
import { useViewStyles } from "@/store/viewStyles";
import { decodeShare } from "@/lib/share";
import { parseMarkdown } from "@/lib/parser";
import { blocksToHtml } from "@/lib/renderHtml";
import { headingPages } from "@/lib/paginate";
import { buildDocxBlob, buildPdfBlob, downloadBlob } from "@/lib/exportActions";
import { getVsCodeApi } from "@/lib/vscode";
import PagedPreview from "@/components/PagedPreview";
import { WordIcon, PdfIcon } from "@/components/ExportIcons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Download } from "lucide-react";

export default function SharedView({ token }) {
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");

  const markdown = useDocStore((s) => s.markdown);
  const styles = useViewStyles();
  const overrides = useDocStore((s) => s.elementOverrides);
  const tocOptions = useDocStore((s) => s.tocOptions);
  const hrPageBreak = useDocStore((s) => s.hrPageBreak);
  const pages = useDocStore((s) => s.pages);

  const open = async (pass = "") => {
    try {
      const shared = await decodeShare(token, pass);
      const s = useDocStore.getState();
      useDocStore.setState({
        compact: shared.compact,
        cover: shared.styles.coverPage || { enabled: false, template: "executive" },
        markdown: shared.markdown, fileName: shared.fileName, styles: shared.styles,
        elementOverrides: shared.elementOverrides, hrPageBreak: shared.hrPageBreak, assetBase: "", customCss: "",
        documentMeta: { ...s.documentMeta, ...shared.documentMeta },
        tocOptions: { ...s.tocOptions, ...shared.tocOptions },
      });
      setError(null);
      setDoc(shared);
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    setDoc(null);
    open();
  }, [token]);

  const blocks = useMemo(() => parseMarkdown(markdown), [markdown]);
  const pageMap = useMemo(() => headingPages(pages), [pages]);
  const html = useMemo(
    () => (doc ? blocksToHtml(blocks, styles, { hrPageBreak, pageMap, tocOptions }, overrides) : ""),
    [doc, blocks, styles, hrPageBreak, pageMap, tocOptions, overrides]
  );

  const run = async (format) => {
    const vscode = getVsCodeApi();
    if (vscode) { vscode.postMessage({ type: "requestExport", format, name: doc.fileName }); return; }
    setBusy(format);
    try {
      downloadBlob(await (format === "docx" ? buildDocxBlob() : buildPdfBlob()), `${doc.fileName}.${format}`);
    } catch (err) {
      alert(`Export failed: ${err.message}`);
    } finally {
      setBusy("");
    }
  };

  const saveMarkdown = () => {
    const vscode = getVsCodeApi();
    if (vscode) vscode.postMessage({ type: "saveMarkdown", name: doc.fileName, text: markdown });
    else downloadBlob(new Blob([markdown], { type: "text/markdown" }), `${doc.fileName}.md`);
  };

  if (!doc) {
    const needsPassword = error?.code === "password" || error?.code === "wrong-password";
    return (
      <div className="flex h-screen items-center justify-center bg-background p-6 text-foreground">
        <div className="w-full max-w-sm space-y-3 rounded-xl border p-6 text-center text-sm">
          <h1 className="text-base font-semibold">Shared document</h1>
          <p className={error && error.code !== "password" ? "text-red-500" : "text-muted-foreground"}>{error ? error.message : "Opening…"}</p>
          {needsPassword && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); open(password); }}>
              <Input type="password" autoFocus value={password} aria-label="Password" placeholder="Password" onChange={(e) => setPassword(e.target.value)} />
              <Button type="submit" size="sm" disabled={!password}>Open</Button>
            </form>
          )}
          {!getVsCodeApi() && error && <a className="block text-primary underline" href="/">Go to md2docs</a>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
        <span className="truncate text-sm font-semibold">{doc.fileName}</span>
        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">View only</span>
        {doc.expiresAt > 0 && <span className="text-[11px] text-muted-foreground">expires {new Date(doc.expiresAt).toLocaleString()}</span>}
        <div className="ml-auto flex items-center gap-1.5">
          {doc.allowDownload && (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={saveMarkdown}>
              <Download className="h-3.5 w-3.5" /> .md
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={busy === "pdf"} onClick={() => run("pdf")}>
            <PdfIcon className="h-4 w-4" /> {busy === "pdf" ? "Working…" : "PDF"}
          </Button>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={busy === "docx"} onClick={() => run("docx")}>
            <WordIcon className="h-4 w-4" /> Word
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <PagedPreview html={html} readOnly />
      </div>
    </div>
  );
}
