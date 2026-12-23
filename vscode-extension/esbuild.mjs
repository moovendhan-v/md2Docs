// Builds the extension host (dist/extension.js) and the webview UI (dist/webview.*)
import * as esbuild from "esbuild";
import fs from "fs";
import path from "path";
import { createRequire } from "module";

const watch = process.argv.includes("--watch");
const root = path.resolve("..");
const require = createRequire(path.join(root, "package.json"));

// The webview shares the website's source, so its dependencies come from the root.
if (!fs.existsSync(path.join(root, "node_modules"))) {
  console.error("Run `npm ci` in the repository root first: the webview is built from ../src.");
  process.exit(1);
}

// Tailwind → plain CSS (KaTeX is imported separately so esbuild can copy its fonts)
const postcss = require("postcss");
const tailwind = require("tailwindcss");
const config = (await import(path.join(root, "tailwind.config.js"))).default;
const source = fs.readFileSync(path.join(root, "app/globals.css"), "utf8").replace(/@import\s+"katex[^;]*;/, "");
const css = await postcss([
  tailwind({ ...config, content: [path.join(root, "src/**/*.{ts,tsx}")] }),
  require("autoprefixer"),
]).process(source, { from: path.join(root, "app/globals.css") });
fs.mkdirSync(".tmp", { recursive: true });
fs.writeFileSync(".tmp/globals.css", css.css);

fs.rmSync("dist", { recursive: true, force: true });

const host = {
  entryPoints: ["src/extension.js"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  logLevel: "info",
};

const webview = {
  entryPoints: { webview: "webview/main.tsx" },
  bundle: true,
  outdir: "dist",
  format: "iife",
  platform: "browser",
  target: "chrome114",
  jsx: "automatic",
  minify: !watch,
  tsconfig: path.join(root, "tsconfig.json"),
  nodePaths: [path.join(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
  // fonts are inlined: the PDF capture runs in a frame that can't load webview URLs
  loader: { ".woff2": "dataurl", ".woff": "empty", ".ttf": "empty" },
  logLevel: "info",
};

if (watch) {
  for (const options of [host, webview]) await (await esbuild.context(options)).watch();
  console.log("Watching for changes…");
} else {
  await Promise.all([esbuild.build(host), esbuild.build(webview)]);
}
