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
  const { activeKey, all: account, repos, paths, busy, note, refreshFiles, listFiles, place, set } = useGitStore();
  const open = splitKey(activeKey);
  // a document that isn't in a repository yet becomes a new file of the one its first diagram is from
  const [chosen, setChosen] = useState(() => repos[0]?.id || "");
  const id = open.repo || chosen;
  const repo = repos.find((r) => r.id === id) || account.find((r) => r.id === id);
  const [q, setQ] = useState("");
  // a diagram saved in md2arch a moment ago should be there
  useEffect(() => { if (id) (open.repo ? refreshFiles : listFiles)(id); }, [id]);
  const all = useMemo(() => diagramsIn(paths[id] || []), [paths, id]);
  const found = all.filter((d) => `${d.name} ${d.picture}`.toLowerCase().includes(q.toLowerCase()));
  const origin = archOrigin(window.location);

  const insert = async (d) => {
    const file = open.repo ? open.path : await place(id);
    if (!file) return; // the reason is in the status bar
    set({ dialog: "" });
    onInsert(diagramMarkdown(file, d));
  };

  return (
    <>
      <DialogTitle>Insert a diagram</DialogTitle>
      {open.repo
        ? <p className="text-xs text-muted-foreground">Made in md2arch, in {id}. When a diagram changes there, this document shows the new version.</p>
        : (
          <>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              From
              <select aria-label="Repository" className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-foreground" value={chosen} onChange={(e) => setChosen(e.target.value)}>
                <option value="" disabled>Choose a repository…</option>
                {account.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
              </select>
            </label>
            {id && <p className="text-xs text-muted-foreground">Your document becomes a new file there. Nothing is on GitHub until you commit.</p>}
          </>
        )}
      {all.length > 6 && <Input autoFocus aria-label="Search diagrams" className="h-8 text-xs" placeholder={`Search ${all.length} diagrams…`} value={q} onChange={(e) => setQ(e.target.value)} />}
      {id && !paths[id] && <p className="py-6 text-center text-xs text-muted-foreground">{!busy && note?.bad ? note.text : "Loading files…"}</p>}
      {id && paths[id] && !all.length && (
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
              <button type="button" title={d.picture} disabled={!!busy} onClick={() => insert(d)}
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
