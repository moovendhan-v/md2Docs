#!/usr/bin/env node

import { program } from "commander";
import fs from "fs";
import path from "path";
import { register } from "tsx/esm/api";
import { Packer } from "docx";

register(); // the shared library is TypeScript
const { parseMarkdown } = await import("../src/lib/parser.ts");
const { exportDocx } = await import("../src/lib/exportDocx.ts");
const { TEMPLATES } = await import("../src/lib/templates.ts");
const { parseFrontMatter, findTemplate } = await import("../src/lib/frontMatter.ts");
const { nodeImage } = await import("./images.js");
const { parseTemplate } = await import("../src/lib/templateFile.ts");
const { findTemplate: templateFileFor } = await import("../tools/templateFiles.mjs");

program
  .name("md2docs")
  .description("Convert Markdown to professional Word (.docx) documents")
  .version("0.1.0")
  .argument("<file>", "input markdown file")
  .option("-o, --output <file>", "output docx file path")
  .option("-t, --template <name>", `template name (${Object.keys(TEMPLATES).join(", ")})`)
  .option("--hr-page-break", "treat horizontal rules (---) as page breaks", false)
  .action(async (file, options) => {
    try {
      const inputPath = path.resolve(file);
      if (!fs.existsSync(inputPath)) throw new Error(`Input file '${file}' not found.`);

      const outputPath = path.resolve(options.output || inputPath.replace(/(\.(md|markdown|txt))?$/i, ".docx"));
      if (outputPath === inputPath) throw new Error("The output file would overwrite the input.");

      const markdown = fs.readFileSync(inputPath, "utf-8");
      const front = parseFrontMatter(markdown);
      // -t beats the file's own lines, which beat a md2docs.template.json nearby
      const found = !options.template && templateFileFor(inputPath, process.cwd());
      const own = found && parseTemplate(found.json);
      const sets = [own ? { [own.id]: own } : {}, TEMPLATES];
      const name = options.template || front.template || own?.name || "boardroom";
      const key = findTemplate(name, ...sets);
      if (!key) throw new Error(`Template '${name}' not found. Available: ${Object.keys(TEMPLATES).join(", ")}`);
      const template = key === own?.id ? own : TEMPLATES[key];
      if (template.styles.elements?.length) console.warn("Note: designed logos, borders and watermarks are left out here. The GitHub Action and VS Code draw them.");
      const blocks = parseMarkdown(markdown);
      const doc = await exportDocx(blocks, template.styles, path.basename(outputPath, ".docx"), {
        hrPageBreak: options.hrPageBreak,
        documentMeta: front.meta,
        assets: { image: (src) => nodeImage(src, path.dirname(inputPath)) },
      });
      fs.writeFileSync(outputPath, await Packer.toBuffer(doc));
      console.log(`Successfully created: ${outputPath}`);
    } catch (error) {
      console.error("Failed to generate document:", error.message);
      process.exit(1);
    }
  });

await program.parseAsync(process.argv);
