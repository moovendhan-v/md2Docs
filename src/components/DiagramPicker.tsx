//@ts-nocheck
/* Choose a diagram made in md2arch, from the repository of the open file. */
import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useGitStore, splitKey } from "@/store/useGitStore";
import { archOrigin, archUrl, diagramMarkdown, diagramsIn } from "@/lib/md2arch";

const encode = (path) => path.split("/").map(encodeURIComponent).join("/");
const SHOWN = 30;

export default function DiagramPicker({ onInsert }) {
  const { activeKey, repos, paths, busy, note, refreshFiles, set } = useGitStore();
  const { repo: id, path: file } = splitKey(activeKey);
  const repo = repos.find((r) => r.id === id);
  const [q, setQ] = useState("");
  // a diagram saved in md2arch a moment ago should be there
  useEffect(() => { if (id) refreshFiles(id); }, [id]);
  const all = useMemo(() => diagramsIn(paths[id] || []), [paths, id]);
  const found = all.filter((d) => `${d.name} ${d.picture}`.toLowerCase().includes(q.toLowerCase()));
  const origin = archOrigin(window.location);

  if (!repo) {
    return (
      <>
        <DialogTitle>Insert a diagram</DialogTitle>
        <p className="text-sm text-muted-foreground">Diagrams come from the repository your document is in. Open a file from a repository, or commit this document to one first.</p>
        <Button size="sm" variant="outline" className="h-8 self-end text-xs" onClick={() => set({ dialog: "" })}>Close</Button>
      </>
    );
  }
  return (
    <>
      <DialogTitle>Insert a diagram</DialogTitle>
      <p className="text-xs text-muted-foreground">Made in md2arch, in {id}. When a diagram changes there, this document shows the new version.</p>
      {all.length > 6 && <Input autoFocus aria-label="Search diagrams" className="h-8 text-xs" placeholder={`Search ${all.length} diagrams…`} value={q} onChange={(e) => setQ(e.target.value)} />}
      {!paths[id] && <p className="py-6 text-center text-xs text-muted-foreground">{!busy && note?.bad ? note.text : "Loading files…"}</p>}
      {paths[id] && !all.length && (
        <div className="space-y-1 rounded-md border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
          <p className="font-medium text-foreground">No diagrams in this repository yet</p>
          <p>Draw one in md2arch and save it to {id}, with “pictures” switched on.</p>
        </div>
      )}
      {all.length > 0 && !found.length && <p className="py-6 text-center text-xs text-muted-foreground">No diagram matches.</p>}
      {found.length > 0 && (
        <ul aria-label="Diagrams" className="grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto p-0.5">
          {found.slice(0, SHOWN).map((d) => (
            <li key={d.picture}>
              <button type="button" title={d.picture} onClick={() => { set({ dialog: "" }); onInsert(diagramMarkdown(file, d)); }}
                className="block w-full overflow-hidden rounded-md border border-border text-left outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
                <img loading="lazy" alt="" src={`/api/gh/raw/${encode(id)}/${encodeURIComponent(repo.branch)}/${encode(d.picture)}`} className="h-28 w-full border-b border-border bg-white object-contain p-2" />
                <span className="block truncate px-2.5 pt-1.5 text-xs font-medium">{d.name}</span>
                <span className="block truncate px-2.5 pb-1.5 text-[11px] text-muted-foreground">{d.workspace}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > SHOWN && <p className="text-[11px] text-muted-foreground">{found.length - SHOWN} more. Search to find them.</p>}
      <a href={archUrl(origin)} target="_blank" rel="noopener" className="flex items-center gap-1 self-start text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
        Open md2arch <ExternalLink className="h-3 w-3" />
      </a>
    </>
  );
}
