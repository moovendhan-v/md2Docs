//@ts-nocheck
/* Open Markdown from a GitHub repository and commit it back. Web only: in VS
   Code the editor already does this. Hidden until the server has a GitHub app. */
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDocStore } from "@/store/useDocStore";
import { parseTemplate, templateToJson, TEMPLATE_FILE } from "@/lib/templateFile";
import { Github, RefreshCw, ExternalLink } from "lucide-react";

async function call(url, init) {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "GitHub request failed"), { status: res.status });
  return data;
}
const query = (o) => new URLSearchParams(o).toString();
const baseName = (path) => path.split("/").pop().replace(/\.(md|markdown)$/i, "");
const folderOf = (path) => path.split("/").slice(0, -1);
const rawBase = (repo, ref, folder) =>
  `${window.location.origin}/api/gh/raw/${repo.split("/").concat(ref, folder).map(encodeURIComponent).join("/")}/`;

/* The nearest md2docs.template.json above the file, pictures embedded. */
async function repoTemplate(repo, ref, path, paths) {
  const folders = folderOf(path);
  for (let n = folders.length; n >= 0; n--) {
    const file = [...folders.slice(0, n), TEMPLATE_FILE].join("/");
    if (!paths.includes(file)) continue;
    const data = JSON.parse((await call(`/api/gh/file?${query({ repo, ref, path: file })}`)).text);
    for (const el of data.elements || data.styles?.elements || []) {
      if (el?.type !== "image" || typeof el.src !== "string" || /^[a-z]+:|^\/|\.\./i.test(el.src)) continue;
      const picture = [...folders.slice(0, n), el.src].join("/");
      el.src = (await call(`/api/gh/file?${query({ repo, ref, path: picture, as: "dataurl" })}`)).dataUrl;
    }
    return parseTemplate(JSON.stringify(data));
  }
}

const select = "h-8 w-full rounded-md border border-input bg-background px-2 text-xs";

export default function GitHubSync({ onLoad }) {
  const markdown = useDocStore((s) => s.markdown);
  const fileName = useDocStore((s) => s.fileName);
  const [account, setAccount] = useState(null);
  const [open, setOpen] = useState(false);
  const [repos, setRepos] = useState([]);
  const [repo, setRepo] = useState("");
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState("");
  const [paths, setPaths] = useState([]);
  const [filter, setFilter] = useState("");
  const [opened, setOpened] = useState(null); // { repo, branch, path, sha, text }
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState("");
  const [pullRequest, setPullRequest] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(null); // { text, url, bad }
  const [newer, setNewer] = useState(null); // GitHub's version when both sides changed

  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then(setAccount).catch(() => {});
    const url = new URL(window.location.href);
    const error = url.searchParams.get("auth_error");
    if (error || url.searchParams.has("github")) {
      setOpen(true);
      if (error) setNote({ text: error, bad: true });
      url.searchParams.delete("github");
      url.searchParams.delete("auth_error");
      window.history.replaceState(null, "", url);
    }
  }, []);

  const run = async (label, work) => {
    setBusy(label);
    setNote(null);
    try {
      await work();
    } catch (err) {
      if (err.status === 401) setAccount((a) => ({ ...a, user: null }));
      setNote({ bad: true, text: err.status === 409 || err.status === 422
        ? "GitHub has a different version of this file. Press Get latest first."
        : err.message });
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    if (open && account?.user && !repos.length) run("Loading repositories…", async () => setRepos(await call("/api/gh/repos")));
  }, [open, account]);

  const loadTree = async (id, ref) => {
    const tree = await call(`/api/gh/tree?${query({ repo: id, ref })}`);
    setPaths(tree.paths);
    if (tree.truncated) setNote({ text: "This repository is very large, so some files aren't listed." });
  };
  const chooseRepo = (id) => run("Loading…", async () => {
    const found = repos.find((r) => r.id === id);
    setRepo(id);
    setPaths([]);
    setBranch(found?.branch || "");
    if (!found) return;
    setBranches(await call(`/api/gh/branches?${query({ repo: id })}`));
    await loadTree(id, found.branch);
  });
  const chooseBranch = (ref) => run("Loading…", async () => {
    setBranch(ref);
    await loadTree(repo, ref);
  });

  const show = async (next) => {
    const folder = folderOf(next.path);
    onLoad(next.text, baseName(next.path));
    useDocStore.setState({ assetBase: rawBase(next.repo, next.branch, folder), elementOverrides: {} });
    setOpened(next);
    setTarget(next.path);
    setMessage(`Update ${next.path}`);
    setNewer(null);
    const template = await repoTemplate(next.repo, next.branch, next.path, paths).catch((err) => {
      setNote({ bad: true, text: `${TEMPLATE_FILE} was ignored: ${err.message}` });
    });
    if (template) {
      const s = useDocStore.getState();
      useDocStore.setState({ customTemplates: { ...s.customTemplates, [template.id]: template }, templateKey: template.id, styles: template.styles });
    }
  };

  const read = async (id, ref, path) => ({ repo: id, branch: ref, path, ...(await call(`/api/gh/file?${query({ repo: id, ref, path })}`)) });
  const openFile = (path) => run("Opening…", async () => {
    await show(await read(repo, branch, path));
    setOpen(false);
  });

  /* Uploading or renaming another document breaks the link to the repo file. */
  const linked = opened && fileName === baseName(opened.path);
  const edited = linked && markdown !== opened.text;

  const getLatest = () => run("Getting the latest…", async () => {
    const latest = await read(opened.repo, opened.branch, opened.path);
    if (latest.sha === opened.sha) setNote({ text: "You already have the latest version." });
    else if (!edited) {
      await show(latest);
      setNote({ text: "Updated from GitHub." });
    } else {
      setNewer(latest);
      setNote({ bad: true, text: "This file changed on GitHub and you have edits too. Yours are still here." });
    }
  });

  const commit = (path, content, sha, text) => call("/api/gh/commit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repo, branch, path, content, sha, message: text, pullRequest }),
  });

  const save = () => run("Committing…", async () => {
    const path = target.trim().replace(/^\/+/, "");
    const same = linked && opened.repo === repo && opened.branch === branch && opened.path === path;
    if (!same && paths.includes(path) && !window.confirm(`Replace ${path} in ${repo}?`)) return;
    const sha = same ? opened.sha : paths.includes(path) ? (await read(repo, branch, path)).sha : undefined;
    const done = await commit(path, markdown, sha, message.trim() || `Update ${path}`);
    if (!done.pullRequest) {
      setOpened({ repo, branch, path, sha: done.sha, text: markdown });
      useDocStore.getState().setFileName(baseName(path));
      if (!paths.includes(path)) setPaths((all) => [...all, path]);
    }
    setNote({ text: done.pullRequest ? "Pull request opened." : "Committed.", url: done.url });
  });

  const saveTemplate = () => run("Committing the template…", async () => {
    const s = useDocStore.getState();
    const current = { name: s.customTemplates[s.templateKey]?.name || s.templateKey, base: s.customTemplates[s.templateKey]?.base, styles: s.styles };
    const sha = paths.includes(TEMPLATE_FILE) ? (await read(repo, branch, TEMPLATE_FILE)).sha : undefined;
    if (sha && !window.confirm(`Replace ${TEMPLATE_FILE} in ${repo}?`)) return;
    const done = await commit(TEMPLATE_FILE, templateToJson(current), sha, "Update the md2docs template");
    if (!done.pullRequest && !sha) setPaths((all) => [...all, TEMPLATE_FILE]);
    setNote({ text: done.pullRequest ? "Pull request opened." : "Template committed.", url: done.url });
  });

  const signOut = () => run("Signing out…", async () => {
    await call("/api/auth/logout", { method: "POST" });
    setAccount({ configured: true, user: null });
    setRepos([]); setRepo(""); setPaths([]); setOpened(null);
  });

  if (!account?.configured) return null;
  const files = paths.filter((p) => /\.(md|markdown)$/i.test(p) && p.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setOpen(true)}>
        <Github className="h-3.5 w-3.5" /> GitHub
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-3 overflow-y-auto" aria-describedby={undefined}>
          <DialogTitle>GitHub sync</DialogTitle>
          {!account.user ? (
            <>
              <p className="text-xs text-muted-foreground">
                Sign in to open Markdown from your repositories and commit it back. GitHub will ask for access to your repositories.
              </p>
              <Button className="gap-2" onClick={() => window.location.assign("/api/auth/github/login")}>
                <Github className="h-4 w-4" /> Sign in with GitHub
              </Button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs">
                <span>Signed in as <b>{account.user.login}</b></span>
                <button className="underline text-muted-foreground" onClick={signOut}>Sign out</button>
              </div>
              <select aria-label="Repository" className={select} value={repo} onChange={(e) => chooseRepo(e.target.value)}>
                <option value="">Choose a repository…</option>
                {repos.map((r) => <option key={r.id} value={r.id}>{r.id}{r.private ? " (private)" : ""}</option>)}
              </select>
              {repo && (
                <>
                  <select aria-label="Branch" className={select} value={branch} onChange={(e) => chooseBranch(e.target.value)}>
                    {(branches.length ? branches : [branch]).map((b) => <option key={b}>{b}</option>)}
                  </select>
                  <Input aria-label="Find a file" className="h-8 text-xs" placeholder="Find a Markdown file…" value={filter} onChange={(e) => setFilter(e.target.value)} />
                  <ul className="max-h-40 overflow-y-auto rounded-md border border-border/50" aria-label="Markdown files">
                    {files.slice(0, 200).map((p) => (
                      <li key={p}>
                        <button className="w-full truncate px-2 py-1 text-left text-xs hover:bg-muted" onClick={() => openFile(p)}>{p}</button>
                      </li>
                    ))}
                    {!files.length && <li className="px-2 py-1 text-xs text-muted-foreground">No Markdown files</li>}
                  </ul>

                  <div className="space-y-2 border-t border-border/50 pt-3">
                    {linked && (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate">Open: <b>{opened.path}</b>{edited ? " (edited)" : ""}</span>
                        <Button variant="outline" size="sm" className="h-7 shrink-0 gap-1 text-xs" onClick={getLatest}><RefreshCw className="h-3 w-3" /> Get latest</Button>
                      </div>
                    )}
                    {newer && (
                      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => window.confirm("Discard your edits and use GitHub's version?") && run("Loading…", () => show(newer))}>
                        Replace mine with GitHub's version
                      </Button>
                    )}
                    <Input aria-label="File path" className="h-8 text-xs" placeholder="docs/file.md" value={target} onChange={(e) => setTarget(e.target.value)} />
                    <Input aria-label="Commit message" className="h-8 text-xs" placeholder="Commit message" value={message} onChange={(e) => setMessage(e.target.value)} />
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={pullRequest} onChange={(e) => setPullRequest(e.target.checked)} />
                      Open a pull request instead of committing to {branch}
                    </label>
                    <div className="flex gap-2">
                      <Button size="sm" className="h-8 text-xs" disabled={!!busy || !/\.(md|markdown)$/i.test(target.trim())} onClick={save}>Commit this document</Button>
                      <Button variant="outline" size="sm" className="h-8 text-xs" disabled={!!busy} onClick={saveTemplate}>Commit current template</Button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
          {busy && <p className="text-xs text-muted-foreground" role="status">{busy}</p>}
          {note && (
            <p role="status" className={`text-xs ${note.bad ? "text-destructive" : "text-foreground"}`}>
              {note.text}{" "}
              {note.url && <a className="inline-flex items-center gap-1 underline" href={note.url} target="_blank" rel="noopener">View on GitHub <ExternalLink className="h-3 w-3" /></a>}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
