import { useMemo } from "react";
import { useDocStore } from "./useDocStore";
import { compactStyles } from "@/lib/styles";
import { parseFrontMatter } from "@/lib/frontMatter";

/* The styles to draw and export with (the design panel edits the plain ones). */
const combine = (styles, compact, cover, file) => {
  const st = compact ? compactStyles(styles) : styles;
  // the file may switch the cover on or off, and says what it prints
  const enabled = file.cover ?? cover?.enabled;
  return enabled ? { ...st, coverPage: { ...cover, ...file.meta, enabled: true } } : st;
};

export const viewStyles = () => {
  const { styles, compact, cover, markdown } = useDocStore.getState();
  return combine(styles, compact, cover, parseFrontMatter(markdown));
};

export function useViewStyles() {
  const styles = useDocStore((s) => s.styles);
  const compact = useDocStore((s) => s.compact);
  const cover = useDocStore((s) => s.cover);
  // as text, so typing in the body doesn't count as a change
  const file = useDocStore((s) => JSON.stringify(parseFrontMatter(s.markdown)));
  return useMemo(() => combine(styles, compact, cover, JSON.parse(file)), [styles, compact, cover, file]);
}
