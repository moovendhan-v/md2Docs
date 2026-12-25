/* What the open file asks for in its front matter, on top of the panel's settings. */
import { useEffect, useMemo } from "react";
import { useDocStore } from "./useDocStore";
import { parseFrontMatter, findTemplate } from "@/lib/frontMatter";
import { TEMPLATES } from "@/lib/templates";

export const docMeta = () => {
  const { documentMeta, markdown } = useDocStore.getState();
  return { ...documentMeta, ...parseFrontMatter(markdown).meta };
};

export function useDocMeta() {
  const documentMeta = useDocStore((s) => s.documentMeta);
  const markdown = useDocStore((s) => s.markdown);
  return useMemo(() => {
    const { meta } = parseFrontMatter(markdown);
    return { ...documentMeta, ...meta, fileTitle: meta.title, fileDate: meta.date };
  }, [documentMeta, markdown]);
}

let before: { templateKey: string; styles: any } | null = null;
const wantedTemplate = () => {
  const s = useDocStore.getState();
  return findTemplate(parseFrontMatter(s.markdown).template, s.customTemplates, TEMPLATES);
};

/* Switch to the file's template, and back again for a file that names none.
   `fresh` is for when something else has just chosen the template. */
export function applyFileTemplate(fresh = false) {
  if (fresh) before = null;
  const key = wantedTemplate();
  const s = useDocStore.getState();
  if (key) {
    before ||= { templateKey: s.templateKey, styles: s.styles };
    s.setTemplate(key);
  } else if (before) {
    useDocStore.setState(before);
    before = null;
  }
}

export function useFileTemplate() {
  const key = useDocStore((s) => findTemplate(parseFrontMatter(s.markdown).template, s.customTemplates, TEMPLATES));
  useEffect(() => { applyFileTemplate(); }, [key]);
}
