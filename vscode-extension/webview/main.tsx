//@ts-nocheck
/* The extension's UI: the very same React app as the website, so the preview
   and the exports behave identically. This file only bridges it to VS Code. */
import "katex/dist/katex.min.css";
import "../.tmp/globals.css";
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import SharedView from "@/components/SharedView";
import { useDocStore } from "@/store/useDocStore";
import { applyFileTemplate } from "@/store/fileSettings";
import { buildDocxBlob, buildPdfBlob, buildHtmlBlob } from "@/lib/exportActions";
import { getVsCodeApi } from "@/lib/vscode";
import { parseTemplate } from "@/lib/templateFile";

const vscode = getVsCodeApi();
const mode = document.body.dataset.mode || "preview";
const builders = { docx: buildDocxBlob, pdf: buildPdfBlob, html: buildHtmlBlob };

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const syncTheme = () => useDocStore.getState().setDark(/vscode-(dark|high-contrast)(?!-light)/.test(document.body.className));
syncTheme();
new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ["class"] });

useDocStore.setState({ markdown: "" });
const root = createRoot(document.getElementById("root"));

// a share link brings its own setting, which is not the user's preference
if (mode !== "shared") {
  useDocStore.subscribe((state, previous) => {
    if (state.compact !== previous.compact) vscode.postMessage({ type: "compact", value: state.compact });
    if (state.cover !== previous.cover) vscode.postMessage({ type: "cover", value: state.cover });
  });
}

window.addEventListener("message", async ({ data: msg }) => {
  const store = useDocStore.getState();
  if (msg.type === "init") {
    // the extension keeps the choice, so command exports use it too
    store.setCompact(Boolean(msg.compact), false);
    if (msg.cover) store.setCover(msg.cover, false);
    if (msg.templateKey) store.setTemplate(msg.templateKey);
    applyFileTemplate(true); // a template named in the Markdown file wins
  } else if (msg.type === "templateFile") {
    const template = parseTemplate(msg.json);
    useDocStore.setState({
      customTemplates: { ...store.customTemplates, [template.id]: template },
      templateKey: template.id,
      styles: template.styles,
      elementOverrides: {},
    });
    applyFileTemplate(true);
  } else if (msg.type === "share") {
    root.render(<SharedView token={msg.token} />);
  } else if (msg.type === "document") {
    useDocStore.setState({
      markdown: msg.markdown,
      fileName: msg.fileName,
      assetBase: msg.assetBase,
      documentMeta: { ...store.documentMeta, title: msg.fileName },
      ...(msg.reset ? { elementOverrides: {} } : {}),
    });
  } else if (msg.type === "runExport") {
    try {
      const blob = await builders[msg.format]();
      vscode.postMessage({ type: "exportResult", id: msg.id, data: await toBase64(blob) });
    } catch (err) {
      vscode.postMessage({ type: "exportResult", id: msg.id, error: err?.message || String(err) });
    }
  }
});

if (mode !== "shared") root.render(<App embedded={mode} />);
vscode.postMessage({ type: "ready" });
