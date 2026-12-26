import { useEffect, useRef, useState } from "react";
import { CheckSquare, ChevronDown, Code2, GitBranch, MessageSquare, Network, Plus, Quote, Sigma, Split, Table2 } from "lucide-react";
import { useGitStore } from "@/store/useGitStore";
import { getVsCodeApi } from "@/lib/vscode";

const ITEMS = [
  ["table", "Table", Table2],
  ["checklist", "Checklist", CheckSquare],
  ["callout", "Callout box", MessageSquare],
  ["quote", "Quote", Quote],
  ["codeblock", "Code block", Code2],
  ["math", "Formula", Sigma],
  ["mermaid", "Mermaid diagram", GitBranch],
  ["hr", "Page break", Split],
] as const;

/* In the editor's toolbar: everything that goes on a line of its own, by name. */
export default function InsertMenu({ onInsert }: { onInsert: (syntax: string) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { user, set } = useGitStore() as { user: unknown; set: (s: object) => void };
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Tab") return setOpen(false);
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      root.current?.querySelector("button")?.focus();
      return;
    }
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    items.at(to % items.length)?.focus();
  };
  const row = "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-muted focus:bg-muted";
  const choose = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  return (
    <div ref={root} className="relative ml-auto" onKeyDown={onKeyDown}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium hover:bg-secondary/80 aria-expanded:bg-secondary">
        <Plus className="h-3.5 w-3.5 text-primary" /> Insert <ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      {open && (
        <div role="menu" aria-label="Insert" className="absolute right-0 top-full z-50 mt-1 w-52 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
          {ITEMS.map(([syntax, name, Icon]) => (
            <button key={syntax} type="button" role="menuitem" tabIndex={-1} className={row} onClick={choose(() => onInsert(syntax))}>
              <Icon className="h-3.5 w-3.5 text-muted-foreground" /> {name}
            </button>
          ))}
          {!!user && !getVsCodeApi() && (
            <button type="button" role="menuitem" tabIndex={-1} className={row} onClick={choose(() => set({ dialog: "diagram" }))}>
              <Network className="h-3.5 w-3.5 text-violet-500" /> Diagram from md2arch
            </button>
          )}
        </div>
      )}
    </div>
  );
}
