# Md2Docs — Markdown to Word & PDF Converter

[![Md2Docs Banner](https://cdn.jsdelivr.net/gh/moovendhan-v/md2Docs@refs/heads/main/vscode-extension/assets/banner.png)](https://md2docs.cybertechmind.com)

**Md2Docs** is a professional VS Code extension that enables you to preview and export your Markdown files into styled, formatted Word (`.docx`) and PDF documents. Directly within VS Code, you can preview the rendered output in real A4 pages, choose between multiple elegant templates, and export high-fidelity documents ready for distribution.


Visit the website at [md2docs.cybertechmind.com](https://md2docs.cybertechmind.com) for more details.


---

## 🚀 Features

- **Paginated A4 Preview**: See exactly what your document will look like when printed or saved. The in-editor preview slices your content into standard A4 pages with accurate headers/footers and page numbering.
- **Native Word (`.docx`) Export**: Generates true Open XML Word documents (using the `docx` library), meaning they are fully editable and compatible with Microsoft Word, Google Docs, LibreOffice, and Pages. No quick HTML wrapping hacks.
- **PDF and HTML Export**: The PDF is a picture of the preview pages, so it looks the same (text in it is not selectable). HTML export is a single self-contained file.
- **Interactive Style & Template Panel**: Toggle between different styles, customize margins, headers, typography, tables, and colors, and see the preview update in real-time.
- **Editor Context Menu & Icons**: Open previews, export PDF, or save Word files directly from the editor's title bar icons or use the File Explorer context menu (right-click any `.md` file).

[![Md2Docs Alternative Banner](https://cdn.jsdelivr.net/gh/moovendhan-v/md2Docs@refs/heads/main/vscode-extension/assets/banner2.png)](https://md2docs.cybertechmind.com)

- **Template Designer**: Drag logos, text, border boxes and lines onto an A4 page, and save it as a template.
- **Details in the File**: `title`, `author`, `organization`, `template` and `cover` lines at the top of a Markdown file set it up for you.
- **Team Templates**: Put `md2docs.template.json` in your project and the preview and exports use it.
- **Searchable PDFs**: Text in exported PDFs can be selected, copied and searched (Latin scripts).
- **Cover Page**: Turn it on under Design → Styles.
- **Your Word Styles**: In the Templates tab, load a `.docx` or `.dotx` to use its fonts, colours, margins and header.
- **Combine Files**: Right-click a folder, or several Markdown files, to export them as one document.
- **Compact Mode**: The **Compact** button under the preview fits a document onto fewer pages, in the preview and in exports.
- **Share Links**: Send a view-only link that carries the document inside it, with optional expiry and password. Open one with **Md2Docs: Open Shared Link**, or in any browser.

---

## 🛠️ How to Use

1. Open any Markdown (`.md`) file in VS Code.
2. Open the **Md2Docs** sidebar or click the **Open Preview** icon in the editor title bar.
3. In the sidebar panel:
   - Preview the paginated layout.
   - Choose a layout/color template that matches your document style.
   - Click **Save as Word (.docx)** or **Save as PDF** to export your document.

[![Md2Docs Customization & Docx Export](https://cdn.jsdelivr.net/gh/moovendhan-v/md2Docs@refs/heads/main/vscode-extension/assets/banner3.png)](https://md2docs.cybertechmind.com)

---

## ⚡ Extension Commands

Md2Docs registers the following commands in VS Code:

- `md-to-docs.preview`: Open the real-time paginated preview beside the editor.
- `md-to-docs.exportDocx`: Export the current Markdown file to Word (`.docx`).
- `md-to-docs.exportPdf`: Export the current Markdown file to PDF.
- `md-to-docs.exportHtml`: Export the current Markdown file to a standalone HTML page.
- `md-to-docs.share`: Create a share link for the current file.
- `md-to-docs.openShared`: Preview a share link someone sent you.

The `md-to-docs.shareBaseUrl` setting chooses which web app the links open in.

---

## 🎨 Advanced Formatting Features

- **Robust Link Bookmarks**: Headers automatically receive bookmark anchors, enabling clickable Table of Contents (TOC) links in both Word and PDF.
- **Ordered List Continuation**: Literal list start numbers (e.g. `3.`) are preserved even when interrupted by code blocks or diagrams.
- **Code Blocks**: Long lines wrap inside the page instead of being clipped.
- **Paginated Code Blocks**: Long code blocks spanning multiple pages split gracefully across page breaks.

---

## 🔧 Building from source

The extension bundles code from the web app, so install both:

```bash
npm ci
```

```bash
cd vscode-extension && npm ci && npm run package
```

Releases are published by GitHub Actions (`.github/workflows/release-vscode.yml`): set the new `version`, merge, then push a `vscode-v<version>` tag.

Word paginates text itself, so page breaks in `.docx` can differ slightly from the preview.

---

## 🌐 Web Dashboard App

Prefer using a web interface? Access the same rendering engine, templates, and styling tools via the web application:

[![Md2Docs Web Dashboard](https://cdn.jsdelivr.net/gh/moovendhan-v/md2Docs@refs/heads/main/vscode-extension/assets/website_banner.png)](https://md2docs.cybertechmind.com)

---

### 🌐 Learn More & Links

[![Author Profile](https://cdn.jsdelivr.net/gh/moovendhan-v/md2Docs@refs/heads/main/vscode-extension/assets/moovendhan_banner.png)](https://profile.cybertechmind.com/)


- **Extension Homepage & App**: [md2docs.cybertechmind.com](https://md2docs.cybertechmind.com)
- **Blog & Tutorials**: [cybertechmind.com](https://www.cybertechmind.com/)
- **Creator Profile**: [profile.cybertechmind.com](https://profile.cybertechmind.com/)

*Created with ❤️ by [Moovendhan V](https://profile.cybertechmind.com/)*

