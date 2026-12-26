import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileText, LayoutGrid, Network, Presentation } from "lucide-react";
import { appLinks } from "../lib/apps";

const LOOK = {
  hub: [LayoutGrid, "bg-zinc-700 text-white"],
  docs: [FileText, "bg-amber-500 text-zinc-950"],
  slides: [Presentation, "bg-blue-600 text-white"],
  arch: [Network, "bg-violet-600 text-white"],
} as const;

/* A button that opens the list of the other apps, below it or (up) above it. */
export function AppMenu({ up = false, className = "", children }: { up?: boolean; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <span
      ref={root}
      className="relative flex"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
        root.current?.querySelector("button")?.focus();
      }}
    >
      <button type="button" aria-label="Switch app" title="Switch app" aria-expanded={open} onClick={() => setOpen(!open)} className={className}>
        {children}
      </button>
      {open && (
        <nav aria-label="Apps" className={`absolute left-0 z-50 w-60 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg ${up ? "bottom-full mb-1" : "top-full mt-1"}`}>
          {appLinks(window.location.hostname).map(({ id, name, makes, url }) => {
            const [Sign, tile] = LOOK[id];
            const here = id === "docs";
            return (
              <a key={id} href={url} aria-current={here ? "true" : undefined} className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] hover:bg-muted focus-visible:bg-muted ${here ? "bg-muted" : ""}`}>
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${tile}`}><Sign className="h-4 w-4" /></span>
                <span className="flex-1">{name}</span>
                <span className="text-xs text-muted-foreground">{here ? "You are here" : makes}</span>
              </a>
            );
          })}
        </nav>
      )}
    </span>
  );
}

/* In the top left corner. Md2Magic puts its own, which knows about its sign-in, in the same place. */
export function AppSwitcher() {
  return (
    <span data-md2magic-slot="" className="flex shrink-0 items-center [&:has(md2magic-switcher)>span]:hidden">
      <AppMenu className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary">
        <LayoutGrid className="h-[18px] w-[18px]" />
      </AppMenu>
    </span>
  );
}
