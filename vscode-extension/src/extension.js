/* Md2Docs extension host. All rendering and file generation happens in the
   webview (the same app as the website); this side feeds it the document,
   asks where to save, and writes the bytes. */
import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { TEMPLATES } from "../../src/lib/templates";
import { readShareToken } from "../../src/lib/share";
import { TEMPLATE_FILE, parseTemplate } from "../../src/lib/templateFile";
import { combineMarkdown, byPath } from "../../src/lib/combine";

const FORMATS = {
  docx: { label: "Word document", filter: "Word Document" },
  pdf: { label: "PDF", filter: "PDF Document" },
  html: { label: "HTML page", filter: "HTML Page" },
  md: { label: "Markdown file", filter: "Markdown" },
};

const isMarkdown = (doc) => !!doc && (doc.languageId === "markdown" || /\.(md|markdown)$/i.test(doc.uri.path));
const baseName = (uri) => path.posix.basename(uri.path).replace(/\.(md|markdown)$/i, "");

let lastMarkdown; // the preview has focus when its buttons/commands run, so remember the file

function targetUri(arg) {
  if (arg instanceof vscode.Uri) return arg;
  const active = vscode.window.activeTextEditor?.document;
  if (isMarkdown(active)) return active.uri;
  if (lastMarkdown) return lastMarkdown;
  return vscode.window.visibleTextEditors.map((e) => e.document).find(isMarkdown)?.uri;
}

const IMAGE_TYPES = { ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".gif": "gif", ".webp": "webp", ".svg": "svg+xml" };

/* The nearest md2docs.template.json, from the document's folder up to the
   workspace root. Picture paths in it are read and embedded. */
async function findTemplate(uri) {
  if (!uri || uri.scheme === "untitled") return;
  const top = vscode.workspace.getWorkspaceFolder(uri)?.uri.path;
  let folder = vscode.Uri.joinPath(uri, "..");
  for (;;) {
    const file = vscode.Uri.joinPath(folder, TEMPLATE_FILE);
    let bytes;
    try { bytes = await vscode.workspace.fs.readFile(file); } catch { /* not here */ }
    if (bytes) {
      try {
        const data = JSON.parse(Buffer.from(bytes).toString("utf8"));
        for (const el of data.elements || data.styles?.elements || []) {
          const type = el?.type === "image" && typeof el.src === "string" && IMAGE_TYPES[path.posix.extname(el.src).toLowerCase()];
          // only pictures kept beside the template
          if (!type || /^([a-z]+:|\/)/i.test(el.src) || el.src.split("/").includes("..")) continue;
          const picture = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, el.src));
          el.src = `data:image/${type};base64,${Buffer.from(picture).toString("base64")}`;
        }
        const json = JSON.stringify(data);
        return { json, name: parseTemplate(json).name };
      } catch (err) {
        vscode.window.showWarningMessage(`Md2Docs: ${TEMPLATE_FILE} was ignored — ${err.message}`);
        return;
      }
    }
    if (!top || folder.path === top || folder.path === "/" || !folder.path.startsWith(top)) return;
    folder = vscode.Uri.joinPath(folder, "..");
  }
}

/* A document that only exists inside a share link. */
const untitled = (name) => vscode.Uri.from({ scheme: "untitled", path: `/${String(name).replace(/[\\/:]/g, "")}.md` });

/* View-only preview of a share link, inside VS Code. */
function openShared(context, link) {
  const token = readShareToken(link);
  if (!token) {
    vscode.window.showErrorMessage("Md2Docs: That is not an md2docs share link.");
    return;
  }
  const panel = vscode.window.createWebviewPanel("md-to-docs.shared", "Shared document", vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
  });
  const view = new MarkdownView(context, panel.webview, "shared", undefined, undefined, token);
  panel.onDidDispose(() => view.dispose());
}

/* One webview running the app, bound to (at most) one markdown file. */
class MarkdownView {
  constructor(context, webview, mode, uri, templateKey, shareToken) {
    this.shareToken = shareToken;
    this.context = context;
    this.webview = webview;
    this.mode = mode;
    this.uri = uri;
    this.templateKey = templateKey;
    this.pending = new Map();
    this.disposables = [];
    this.ready = new Promise((resolve) => (this.markReady = resolve));

    this.setRoots();
    const watcher = vscode.workspace.createFileSystemWatcher(`**/${TEMPLATE_FILE}`);
    const retemplate = () => this.sendTemplate();
    this.disposables.push(watcher, watcher.onDidChange(retemplate), watcher.onDidCreate(retemplate));
    this.disposables.push(
      webview.onDidReceiveMessage((msg) => this.onMessage(msg)),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (this.uri && e.document.uri.toString() === this.uri.toString()) this.scheduleSend();
      })
    );
    webview.html = this.html();
  }

  setRoots() {
    const roots = [
      vscode.Uri.joinPath(this.context.extensionUri, "dist"),
      ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri),
    ];
    if (this.uri && this.uri.scheme !== "untitled") roots.push(vscode.Uri.joinPath(this.uri, ".."));
    this.webview.options = { enableScripts: true, localResourceRoots: roots };
  }

  async sendTemplate() {
    if (this.mode === "shared" || this.mode === "export") return;
    const found = await findTemplate(this.uri);
    if (found && found.json !== this.template) {
      this.template = found.json;
      await this.webview.postMessage({ type: "templateFile", json: found.json });
    }
  }

  setDocument(uri) {
    if (this.uri?.toString() === uri.toString()) return;
    this.uri = uri;
    this.send(true);
    this.sendTemplate();
  }

  scheduleSend() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.send(), 150);
  }

  /* Sends the editor buffer, so unsaved changes are previewed and exported. */
  async send(reset = false) {
    if (!this.uri) return;
    if (this.content !== undefined) {
      const assetBase = this.webview.asWebviewUri(vscode.Uri.joinPath(this.uri, "..")).toString() + "/";
      await this.webview.postMessage({ type: "document", markdown: this.content, fileName: baseName(this.uri), assetBase, reset });
      return;
    }
    const uri = this.uri;
    const doc = await vscode.workspace.openTextDocument(uri);
    const assetBase = uri.scheme === "untitled" ? "" : this.webview.asWebviewUri(vscode.Uri.joinPath(uri, "..")).toString() + "/";
    await this.webview.postMessage({ type: "document", markdown: doc.getText(), fileName: baseName(uri), assetBase, reset });
  }

  async onMessage(msg) {
    if (msg.type === "ready" && this.mode === "shared") {
      await this.webview.postMessage({ type: "share", token: this.shareToken });
      this.markReady();
    } else if (msg.type === "ready") {
      await this.webview.postMessage({ type: "init", templateKey: this.templateKey, compact: this.context.globalState.get("compact", false), cover: this.context.globalState.get("cover") });
      await this.sendTemplate();
      if (this.templateJson) await this.webview.postMessage({ type: "templateFile", json: this.templateJson });
      await this.send(true);
      this.markReady();
    } else if (msg.type === "compact") {
      await this.context.globalState.update("compact", msg.value);
    } else if (msg.type === "cover") {
      await this.context.globalState.update("cover", msg.value);
    } else if (msg.type === "requestExport") {
      await this.export(msg.format, msg.name);
    } else if (msg.type === "requestShare") {
      await this.share();
    } else if (msg.type === "copy") {
      await vscode.env.clipboard.writeText(msg.text);
    } else if (msg.type === "openShared") {
      openShared(this.context, msg.link);
    } else if (msg.type === "saveTemplate") {
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const target = await vscode.window.showSaveDialog({
        defaultUri: folder && vscode.Uri.joinPath(folder, TEMPLATE_FILE),
        filters: { "Md2Docs template": ["json"] },
      });
      if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(msg.text, "utf8"));
    } else if (msg.type === "saveMarkdown") {
      const target = await askWhereToSave(untitled(msg.name), "md");
      if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(msg.text, "utf8"));
    } else if (msg.type === "openLink") {
      this.openLink(msg.href);
    } else if (msg.type === "exportResult") {
      this.pending.get(msg.id)?.(msg);
      this.pending.delete(msg.id);
    }
  }

  openLink(href) {
    if (/^(https?|mailto):/i.test(href)) vscode.env.openExternal(vscode.Uri.parse(href));
    else if (this.uri && !/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      vscode.commands.executeCommand("vscode.open", vscode.Uri.joinPath(this.uri, "..", decodeURIComponent(href.split("#")[0])));
    }
  }

  /* Asks the webview for the file's bytes. */
  generate(format) {
    const id = `${Date.now()}-${Math.random()}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("Timed out while generating the file")); }, 120000);
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(msg.error));
        else resolve(Buffer.from(msg.data, "base64"));
      });
      this.webview.postMessage({ type: "runExport", format, id });
    });
  }

  share() {
    const baseUrl = vscode.workspace.getConfiguration("md-to-docs").get("shareBaseUrl");
    return this.webview.postMessage({ type: "openShare", baseUrl });
  }

  async export(format, name) {
    const source = this.uri || (name && untitled(name));
    if (!source) {
      vscode.window.showErrorMessage("Md2Docs: Open a Markdown file first.");
      return;
    }
    const target = await askWhereToSave(source, format);
    if (target) await save(target, format, () => this.generate(format));
  }

  /* Inlined so html2canvas's cloned document keeps the styles. */
  css() {
    return fs.readFileSync(path.join(this.context.extensionPath, "dist", "webview.css"), "utf8");
  }

  html() {
    const asset = (name) => this.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", name));
    const nonce = [...Array(32)].map(() => Math.floor(Math.random() * 36).toString(36)).join("");
    const src = this.webview.cspSource;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${src} https: data: blob:; style-src ${src} 'unsafe-inline'; font-src ${src} data:; script-src 'nonce-${nonce}'; connect-src ${src} https: data: blob:;">
<style>${this.css()}</style>
<style>body { padding: 0; margin: 0; }</style>
</head>
<body data-mode="${this.mode}">
<div id="root"></div>
<script nonce="${nonce}" src="${asset("webview.js")}"></script>
</body>
</html>`;
  }

  dispose() {
    clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
    this.pending.forEach((done) => done({ error: "The preview was closed" }));
    this.pending.clear();
  }
}

async function askWhereToSave(source, format) {
  const name = `${baseName(source)}.${format}`;
  const folder = source.scheme === "untitled" ? vscode.workspace.workspaceFolders?.[0]?.uri : vscode.Uri.joinPath(source, "..");
  return vscode.window.showSaveDialog({
    defaultUri: folder ? vscode.Uri.joinPath(folder, name) : undefined,
    filters: { [FORMATS[format].filter]: [format] },
  });
}

async function save(target, format, generate) {
  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Md2Docs: creating ${FORMATS[format].label}…` },
      async () => vscode.workspace.fs.writeFile(target, await generate())
    );
  } catch (err) {
    console.error(err);
    vscode.window.showErrorMessage(`Md2Docs: Export failed — ${err.message}`);
    return;
  }
  vscode.window.showInformationMessage(`Md2Docs: Saved ${path.posix.basename(target.path)}`, "Open File").then((choice) => {
    if (choice) vscode.env.openExternal(target);
  });
}

async function pickTemplate(uri) {
  const items = Object.entries(TEMPLATES).map(([key, t]) => ({ label: t.name, description: key, key }));
  const file = await findTemplate(uri);
  if (file) items.unshift({ label: file.name, description: TEMPLATE_FILE, key: "", json: file.json });
  return vscode.window.showQuickPick(items, { placeHolder: "Choose a document template…", matchOnDescription: true });
}

/* Command / context-menu export: runs in a temporary preview beside the editor. */
async function exportCommand(context, format, arg) {
  const uri = targetUri(arg);
  if (!uri) {
    vscode.window.showErrorMessage("Md2Docs: Open a Markdown file first.");
    return;
  }
  const template = await pickTemplate(uri);
  if (!template) return;
  const target = await askWhereToSave(uri, format);
  if (!target) return;

  await runExport(context, format, uri, template, target);
}

/* Renders in a temporary preview beside the editor; `content` replaces the file's text. */
async function runExport(context, format, uri, template, target, content) {
  await save(target, format, async () => {
    const panel = vscode.window.createWebviewPanel(
      "md-to-docs.export",
      `Exporting ${baseName(uri)}`,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, retainContextWhenHidden: true }
    );
    const view = new MarkdownView(context, panel.webview, "export", uri, template.key);
    view.content = content;
    view.templateJson = template.json;
    const closed = panel.onDidDispose(() => view.dispose());
    try {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("The exporter did not start")), 60000));
      await Promise.race([view.ready, timeout]);
      return await view.generate(format);
    } finally {
      closed.dispose();
      view.dispose();
      panel.dispose();
    }
  });
}

/* Markdown files under the chosen files and folders, in name order. */
async function markdownUnder(uris) {
  const found = new Map();
  const visit = async (uri) => {
    const { type } = await vscode.workspace.fs.stat(uri);
    if (type & vscode.FileType.Directory) {
      if (type & vscode.FileType.SymbolicLink) return;
      for (const [name] of await vscode.workspace.fs.readDirectory(uri)) {
        if (name !== "node_modules" && !name.startsWith(".")) await visit(vscode.Uri.joinPath(uri, name));
      }
    } else if (/\.(md|markdown)$/i.test(uri.path)) {
      found.set(uri.toString(), uri);
    }
  };
  for (const uri of uris) await visit(uri);
  return [...found.values()];
}

async function combineCommand(context, arg, selection) {
  let uris = selection?.length ? selection : arg instanceof vscode.Uri ? [arg] : undefined;
  uris ||= await vscode.window.showOpenDialog({
    canSelectFiles: true, canSelectFolders: true, canSelectMany: true, openLabel: "Combine",
  });
  if (!uris?.length) return;
  const files = await markdownUnder(uris);
  if (!files.length) {
    vscode.window.showErrorMessage("Md2Docs: No Markdown files there.");
    return;
  }

  // the folder all of them live in, so relative pictures still resolve
  const folders = files.map((f) => path.posix.dirname(f.path).split("/"));
  let shared = folders[0];
  for (const parts of folders) {
    let n = 0;
    while (n < shared.length && shared[n] === parts[n]) n++;
    shared = shared.slice(0, n);
  }
  const root = files[0].with({ path: shared.join("/") || "/" });

  const sources = await Promise.all(files.map(async (uri) => ({
    path: path.posix.relative(root.path, uri.path),
    text: (await vscode.workspace.openTextDocument(uri)).getText(),
  })));
  sources.sort(byPath);

  const format = await vscode.window.showQuickPick(
    [{ label: "Word", key: "docx" }, { label: "PDF", key: "pdf" }, { label: "HTML", key: "html" }],
    { placeHolder: `Combine ${files.length} files into…` }
  );
  if (!format) return;
  const template = await pickTemplate(files[0]);
  if (!template) return;
  const source = vscode.Uri.joinPath(root, `${path.posix.basename(root.path) || "combined"}.md`);
  const target = await askWhereToSave(source, format.key);
  if (target) await runExport(context, format.key, source, template, target, combineMarkdown(sources));
}

export function activate(context) {
  const previews = new Map(); // uri → { panel, view }
  let sidebar;

  const showPreview = (arg) => {
    const uri = targetUri(arg);
    if (!uri) {
      vscode.window.showErrorMessage("Md2Docs: Open a Markdown file first.");
      return;
    }
    const key = uri.toString();
    if (previews.has(key)) {
      previews.get(key).panel.reveal();
      return previews.get(key).view;
    }
    const panel = vscode.window.createWebviewPanel(
      "md-to-docs.preview",
      `Preview: ${baseName(uri)}`,
      vscode.ViewColumn.Beside,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    const view = new MarkdownView(context, panel.webview, "preview", uri);
    previews.set(key, { panel, view });
    panel.onDidDispose(() => {
      view.dispose();
      previews.delete(key);
    });
    return view;
  };

  const track = (editor) => {
    if (!isMarkdown(editor?.document)) return;
    lastMarkdown = editor.document.uri;
    sidebar?.setDocument(lastMarkdown);
  };
  track(vscode.window.activeTextEditor);

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(track),

    vscode.window.registerWebviewViewProvider(
      "md-to-docs.sidebar",
      {
        resolveWebviewView(webviewView) {
          const view = new MarkdownView(context, webviewView.webview, "sidebar", targetUri());
          sidebar = view;
          webviewView.onDidDispose(() => {
            view.dispose();
            if (sidebar === view) sidebar = undefined;
          });
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } }
    ),

    vscode.commands.registerCommand("md-to-docs.preview", (arg) => { showPreview(arg); }),

    vscode.commands.registerCommand("md-to-docs.share", async (arg) => {
      const view = showPreview(arg);
      if (!view) return;
      await view.ready;
      await view.share();
    }),

    vscode.commands.registerCommand("md-to-docs.combine", (arg, selection) => combineCommand(context, arg, selection)),

    vscode.commands.registerCommand("md-to-docs.openShared", async () => {
      const link = await vscode.window.showInputBox({
        prompt: "Paste an md2docs share link",
        placeHolder: "https://md2docs.cybertechmind.com/#share=…",
        ignoreFocusOut: true,
      });
      if (link) openShared(context, link);
    }),

    ...[["md-to-docs.exportDocx", "docx"], ["md-to-docs.exportPdf", "pdf"], ["md-to-docs.exportHtml", "html"]].map(
      ([command, format]) => vscode.commands.registerCommand(command, (arg) => exportCommand(context, format, arg))
    )
  );
}

export function deactivate() {}
