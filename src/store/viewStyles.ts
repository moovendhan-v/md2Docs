import { useMemo } from "react";
import { useDocStore } from "./useDocStore";
import { compactStyles } from "@/lib/styles";

/* The styles to draw and export with (the design panel edits the plain ones). */
const combine = (styles, compact, cover) => {
  const st = compact ? compactStyles(styles) : styles;
  return cover?.enabled ? { ...st, coverPage: cover } : st;
};

export const viewStyles = () => {
  const { styles, compact, cover } = useDocStore.getState();
  return combine(styles, compact, cover);
};

export function useViewStyles() {
  const styles = useDocStore((s) => s.styles);
  const compact = useDocStore((s) => s.compact);
  const cover = useDocStore((s) => s.cover);
  return useMemo(() => combine(styles, compact, cover), [styles, compact, cover]);
}
