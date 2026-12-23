import { useMemo } from "react";
import { useDocStore } from "./useDocStore";
import { compactStyles } from "@/lib/styles";

/* The styles to draw and export with (the design panel edits the plain ones). */
export const viewStyles = () => {
  const { styles, compact } = useDocStore.getState();
  return compact ? compactStyles(styles) : styles;
};

export function useViewStyles() {
  const styles = useDocStore((s) => s.styles);
  const compact = useDocStore((s) => s.compact);
  return useMemo(() => (compact ? compactStyles(styles) : styles), [styles, compact]);
}
