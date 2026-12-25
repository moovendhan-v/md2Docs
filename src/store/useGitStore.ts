//@ts-nocheck
/* The GitHub workspace: chosen repositories, their files, and uncommitted
   edits kept per file in this browser until they are pushed. */
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { loadItem, saveItem, removeItem } from "@/lib/storage";
import { useDocStore } from "@/store/useDocStore";
import { applyFileTemplate } from "@/store/fileSettings";
import { pictures, pictureLinks } from "@/lib/pictures";
import { combineMarkdown, byPath } from "@/lib/combine";
import { frontMatterEnd } from "@/lib/frontMatter";
import { freePath, readFileLink, readNewLink } from "@/lib/fileLink";
import { diagramMarkdown, diagramsIn } from "@/lib/md2arch";
import { removePictures } from "@/store/usePictures";
import { parseTemplate, templateToJson, TEMPLATE_FILE } from "@/lib/templateFile";

async function call(url, init) {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "GitHub request failed"), { status: res.status });
  return data;
}
const query = (o) => new URLSearchParams(o).toString();

export const keyOf = (repo, path) => `${repo}::${path}`;
export const splitKey = (key = "") => {
  const [repo, ...rest] = key.split("::");
  return { repo, path: rest.join("::") };
};
/* A file that is only in this browser yet has no version to compare with. */
export const isNew = (f) => Boolean(f) && f.orig === null;
export const isChanged = (f) => Boolean(f) && f.text !== f.orig;
export const changedKeys = (files) => Object.keys(files).filter((k) => isChanged(files[k]));
const baseName = (path) => path.split("/").pop().replace(/\.(md|markdown)$/i, "");
const folderOf = (path) => path.split("/").slice(0, -1);
const rawBase = (repo, ref, folder) =>
  `${window.location.origin}/api/gh/raw/${repo.split("/").concat(ref, folder).map(encodeURIComponent).join("/")}/`;

const readFile = (repo, ref, path) => call(`/api/gh/file?${query({ repo, ref, path })}`);

/* The nearest md2docs.template.json above the file, pictures embedded. */
async function repoTemplate(repo, ref, path, paths) {
  const folders = folderOf(path);
  for (let n = folders.length; n >= 0; n--) {
    const file = [...folders.slice(0, n), TEMPLATE_FILE].join("/");
    if (!paths.includes(file)) continue;
    const data = JSON.parse((await readFile(repo, ref, file)).text);
    for (const el of data.elements || data.styles?.elements || []) {
      if (el?.type !== "image" || typeof el.src !== "string" || /^[a-z]+:|^\/|\.\./i.test(el.src)) continue;
      const picture = [...folders.slice(0, n), el.src].join("/");
      el.src = (await call(`/api/gh/file?${query({ repo, ref, path: picture, as: "dataurl" })}`)).dataUrl;
    }
    return parseTemplate(JSON.stringify(data));
  }
}

let ownTemplate = null; // what was chosen before a repository's template took over

function applyTemplate(template) {
  const s = useDocStore.getState();
  if (template) {
    if (!ownTemplate) ownTemplate = { templateKey: s.templateKey, styles: s.styles };
    useDocStore.setState({ customTemplates: { ...s.customTemplates, [template.id]: template }, templateKey: template.id, styles: template.styles });
  } else if (ownTemplate) {
    useDocStore.setState(ownTemplate);
    ownTemplate = null;
  }
}

/* Listener the editor sets so its undo history never crosses two files. */
let onShow = () => {};
export const setOnShow = (fn) => { onShow = fn; };

export const useGitStore = create(persist((set, get) => {
  const fail = (err) => {
    if (err.status === 401) set({ user: null });
    set({ note: { bad: true, text: err.message } });
  };
  const run = async (label, work) => {
    set({ busy: label, note: null });
    try {
      return await work();
    } catch (err) {
      fail(err);
    } finally {
      set({ busy: "" });
    }
  };

  /* Put a stored file in the editor. */
  const show = async (key) => {
    const file = get().files[key];
    const { repo, path } = splitKey(key);
    set({ activeKey: key });
    useDocStore.setState({ markdown: file.text, fileName: baseName(path), assetBase: rawBase(repo, file.branch, folderOf(path)), elementOverrides: {} });
    onShow(file.text);
    try {
      applyTemplate(await repoTemplate(repo, file.branch, path, get().paths[repo] || []));
    } catch (err) {
      set({ note: { bad: true, text: `${TEMPLATE_FILE} was ignored: ${err.message}` } });
    }
    applyFileTemplate(true); // a template named in the file beats the folder's
  };

  const fetchFile = async (repo, path) => {
    const branch = get().repos.find((r) => r.id === repo).branch;
    const { text, sha } = await readFile(repo, branch, path);
    const file = { text, orig: text, sha, branch };
    set({ files: { ...get().files, [keyOf(repo, path)]: file } });
    return file;
  };

  const loadTree = async (id) => {
    const branch = get().repos.find((r) => r.id === id).branch;
    const tree = await call(`/api/gh/tree?${query({ repo: id, ref: branch })}`);
    const added = Object.keys(get().files).filter((k) => isNew(get().files[k]) && splitKey(k).repo === id).map((k) => splitKey(k).path);
    set({ paths: { ...get().paths, [id]: [...new Set([...tree.paths, ...added])] } });
    if (tree.truncated) set({ note: { text: `${id} is very large, so some files aren't listed.` } });
  };

  /* Shows a repository in the sidebar, chosen before or not. Returns its id. */
  const enter = async (name) => {
    const repo = get().all.find((r) => r.id.toLowerCase() === name.toLowerCase())?.id;
    if (!repo) throw new Error(`your GitHub account has no access to ${name}`);
    if (!get().repos.some((r) => r.id === repo)) get().chooseRepos([...get().repos.map((r) => r.id), repo]);
    await loadTree(repo);
    return repo;
  };
  const reveal = (repo, path) => {
    const folders = folderOf(path).map((_, i, all) => keyOf(repo, all.slice(0, i + 1).join("/")));
    set({ expanded: { ...get().expanded, ...Object.fromEntries([repo, ...folders].map((k) => [k, true])) } });
  };

  /* A file that only this browser has until it is committed. Returns its key. */
  const addFile = (repo, name, write) => {
    const list = get().paths[repo] || [];
    const path = freePath(name, (p) => list.includes(p) || Boolean(get().files[keyOf(repo, p)]));
    const branch = get().repos.find((r) => r.id === repo).branch;
    const key = keyOf(repo, path);
    set({ files: { ...get().files, [key]: { text: write(path), orig: null, branch } }, paths: { ...get().paths, [repo]: [...list, path] } });
    reveal(repo, path);
    return key;
  };

  /* Starts the document a link asks for. Returns its key. */
  const startLink = async (link) => {
    const repo = await enter(link.repo);
    if (link.diagram) {
      const diagram = diagramsIn(get().paths[repo]).find((d) => d.picture === link.diagram);
      if (!diagram) throw new Error(`${link.diagram} is not in ${repo}`);
      return addFile(repo, diagram.name, (path) => `# ${diagram.name}\n\n${diagramMarkdown(path, diagram)}\n`);
    }
    // one that was started before and is still empty will do
    const blank = Object.keys(get().files).find((k) => splitKey(k).repo === repo && isNew(get().files[k]) && !get().files[k].text.trim());
    return blank || addFile(repo, "document", () => "");
  };

  /* Loads the file a link asks for, with its place in the sidebar. Returns its key. */
  const openLink = async (link) => {
    const repo = await enter(link.repo);
    reveal(repo, link.path);
    const key = keyOf(repo, link.path);
    if (!isChanged(get().files[key])) await fetchFile(repo, link.path);
    return key;
  };

  const empty = { login: "", repos: [], files: {}, expanded: {}, activeKey: "" };

  return {
    ...empty,
    configured: false,
    user: null,
    all: [], // every repository on the account
    paths: {},
    busy: "",
    note: null,
    dialog: "", // "repos" | "commit" | "history"
    collapsed: false,

    set,

    init: async () => {
      // anything set before the stored drafts are read would overwrite them
      const { persist: saved } = useGitStore;
      if (!saved.hasHydrated()) await new Promise((done) => saved.onFinishHydration(done));
      const me = await fetch("/api/auth/me").then((r) => r.json()).catch(() => null);
      if (!me?.configured) return;
      set({ configured: true, user: me.user });
      const url = new URL(window.location.href);
      const error = url.searchParams.get("auth_error");
      const signedIn = url.searchParams.has("github");
      const link = readFileLink(url.search);
      const fresh = readNewLink(url.search);
      if (error || signedIn) {
        url.searchParams.delete("github");
        url.searchParams.delete("auth_error");
        window.history.replaceState(null, "", url);
        if (error) set({ note: { bad: true, text: error } });
      }
      if (!me.user) {
        if (link || fresh) set({ note: { text: `Sign in with GitHub to open ${link?.path || fresh.repo}.` } });
        return;
      }
      if (link || fresh) {
        for (const p of ["repo", "file", "diagram"]) url.searchParams.delete(p);
        window.history.replaceState(null, "", url);
      }
      // another account on this browser never sees the previous one's files
      if (get().login !== me.user.login) set({ ...empty, login: me.user.login, paths: {} });
      await run("Loading repositories…", async () => {
        set({ all: await call("/api/gh/repos") });
        await Promise.all(get().repos.filter((r) => get().expanded[r.id]).map((r) => loadTree(r.id)));
        let key = get().activeKey;
        if (link) key = await openLink(link).catch((err) => { fail(new Error(`Could not open ${link.path}: ${err.message}`)); return key; });
        if (fresh) key = await startLink(fresh).catch((err) => { fail(new Error(`Could not start a document in ${fresh.repo}: ${err.message}`)); return key; });
        if (get().files[key]) {
          const { repo } = splitKey(key);
          if (!get().paths[repo]) await loadTree(repo);
          await show(key);
        }
        if (signedIn && !get().repos.length) set({ dialog: "repos" });
      });
    },

    signOut: () => run("Signing out…", async () => {
      await call("/api/auth/logout", { method: "POST" });
      get().detach();
      await removePictures(Object.values(get().files).flatMap((f) => pictureLinks(f.text)));
      set({ ...empty, user: null, all: [], paths: {} });
    }),

    chooseRepos: (ids) => {
      const { all, repos } = get();
      const chosen = all.filter((r) => ids.includes(r.id)).map((r) => repos.find((x) => x.id === r.id) || { id: r.id, branch: r.branch, private: r.private });
      set({ repos: chosen, dialog: "" });
      if (!ids.includes(splitKey(get().activeKey).repo)) get().detach();
    },

    /* The document in the editor, not in any repository yet, becomes a new file of one. */
    place: (id) => run("Loading files…", async () => {
      const { markdown, fileName } = useDocStore.getState();
      const repo = await enter(id);
      const key = addFile(repo, fileName || "document", () => markdown);
      const { path } = splitKey(key);
      set({ activeKey: key });
      useDocStore.setState({ fileName: baseName(path), assetBase: rawBase(repo, get().files[key].branch, folderOf(path)) });
      return path;
    }),

    /* The files of a repository that need not be among the chosen ones. */
    listFiles: (id) => run("Loading files…", async () => {
      if (get().repos.some((r) => r.id === id)) return loadTree(id);
      const { branch } = get().all.find((r) => r.id === id);
      const tree = await call(`/api/gh/tree?${query({ repo: id, ref: branch })}`);
      set({ paths: { ...get().paths, [id]: tree.paths } });
    }),

    refreshFiles: (id) => run("Loading files…", () => loadTree(id)),

    toggle: (id) => {
      const open = !get().expanded[id];
      set({ expanded: { ...get().expanded, [id]: open } });
      if (open && !id.includes("::") && !get().paths[id]) run("Loading files…", () => loadTree(id));
    },

    /* The editor no longer shows a repository file (upload, new document). */
    detach: () => {
      if (!get().activeKey) return;
      set({ activeKey: "" });
      useDocStore.setState({ assetBase: "" });
      applyTemplate(null);
    },

    openFile: (repo, path) => run("Opening…", async () => {
      const key = keyOf(repo, path);
      // uncommitted edits win; anything else is read fresh
      if (!isChanged(get().files[key])) await fetchFile(repo, path);
      await show(key);
    }),

    /* Every Markdown file under a folder ("" = the whole repository) as one new
       document, ready to preview and export. The files themselves don't change. */
    openFolder: (repo, folder) => run("Combining…", async () => {
      if (!get().paths[repo]) await loadTree(repo);
      const prefix = folder ? `${folder}/` : "";
      const found = get().paths[repo]
        .filter((p) => p.startsWith(prefix) && /\.(md|markdown)$/i.test(p))
        .map((path) => ({ path, name: path.slice(prefix.length) }))
        .sort(byPath);
      if (!found.length) return set({ note: { text: "No Markdown files there." } });
      if (found.length > 60) throw new Error(`That is ${found.length} files. Pick a smaller folder (up to 60).`);

      const branch = get().repos.find((r) => r.id === repo).branch;
      const sources = [];
      for (let i = 0; i < found.length; i += 6) {
        sources.push(...await Promise.all(found.slice(i, i + 6).map(async ({ path, name }) => {
          const draft = get().files[keyOf(repo, path)];
          return { path: name, text: isChanged(draft) ? draft.text : (await readFile(repo, branch, path)).text };
        })));
      }
      // the first file's details (title, template…) stand for the whole document
      const lines = sources[0].text.split(/\r?\n/);
      const end = frontMatterEnd(lines);
      let text = (end > 0 ? `${lines.slice(0, end + 1).join("\n")}\n\n` : "") + combineMarkdown(sources);
      // a picture not pushed yet is only known by its own short link
      for (const link of pictureLinks(text)) {
        if (pictures[link]) text = text.replace(new RegExp(`[^\\s()"']*${link.replace(".", "\\.")}`, "g"), link);
      }

      const parts = folder ? folder.split("/") : [];
      set({ activeKey: "" });
      useDocStore.setState({
        markdown: text,
        fileName: parts[parts.length - 1] || repo.split("/")[1],
        assetBase: rawBase(repo, branch, parts),
        elementOverrides: {},
      });
      onShow(text);
      applyTemplate(await repoTemplate(repo, branch, `${prefix}x.md`, get().paths[repo]));
      applyFileTemplate(true);
      set({ note: { text: `Combined ${found.length} ${found.length === 1 ? "file" : "files"}. Export with PDF or Word.` } });
    }),

    /* An older version becomes an uncommitted edit: nothing changes on GitHub until a push. */
    restore: (text) => {
      useDocStore.setState({ markdown: text });
      set({ dialog: "", note: { text: "Earlier version restored. Commit to keep it, or discard it in the Commit window." } });
    },

    edit: (text) => {
      const { activeKey, files } = get();
      const file = files[activeKey];
      if (file && file.text !== text) set({ files: { ...files, [activeKey]: { ...file, text } } });
    },

    setBranch: (id, branch) => run("Switching branch…", async () => {
      const files = { ...get().files };
      for (const key of Object.keys(files)) {
        if (splitKey(key).repo !== id) continue;
        if (!isChanged(files[key])) delete files[key];
        else files[key] = { ...files[key], branch };
      }
      set({ repos: get().repos.map((r) => (r.id === id ? { ...r, branch } : r)), files });
      await loadTree(id);
      const { repo, path } = splitKey(get().activeKey);
      if (repo !== id) return;
      if (get().files[get().activeKey]) return set({ note: { text: `Switched to ${branch}. Your uncommitted edits were kept.` } });
      if (!get().paths[id].includes(path)) return get().detach();
      await fetchFile(id, path);
      await show(keyOf(id, path));
    }),

    /* Latest from GitHub. Edited files are never overwritten here. */
    sync: () => run("Syncing…", async () => {
      await Promise.all(get().repos.filter((r) => get().paths[r.id]).map((r) => loadTree(r.id)));
      const key = get().activeKey;
      const file = get().files[key];
      if (!file) return set({ note: { text: "Synced with GitHub." } });
      const { repo, path } = splitKey(key);
      const latest = await readFile(repo, file.branch, path).catch((err) => {
        if (!isNew(file) || err.status !== 404) throw err;
      });
      if (!latest) return set({ note: { text: "Synced with GitHub." } });
      if (latest.sha === file.sha) return set({ note: { text: "Synced with GitHub." } });
      if (isChanged(file) && latest.text !== file.text) {
        return set({ note: { bad: true, key, text: `${path} changed on GitHub too. Your edits are still here; discard them to take GitHub's version.` } });
      }
      await fetchFile(repo, path);
      await show(key);
      set({ note: { text: "Updated from GitHub." } });
    }),

    discard: (key) => run("Discarding…", async () => {
      const { repo, path } = splitKey(key);
      const files = { ...get().files };
      delete files[key];
      const wasNew = isNew(get().files[key]);
      set({ files });
      if (wasNew) await loadTree(repo);
      if (get().activeKey !== key) return;
      if (wasNew && !get().paths[repo].includes(path)) {
        get().detach();
        useDocStore.setState({ markdown: "", fileName: "document" });
        onShow("");
        return;
      }
      if (!get().paths[repo]) await loadTree(repo);
      await fetchFile(repo, path);
      await show(key);
    }),

    /* One commit (or pull request) per repository with every changed file,
       plus the document being added and the template, when asked for. */
    push: ({ message, pullRequest, add, template }) => run("Pushing…", async () => {
      const groups = {};
      const branchOf = (repo) => get().repos.find((r) => r.id === repo).branch;
      const put = (repo, file) => (groups[repo] ||= []).push(file);
      for (const key of changedKeys(get().files)) {
        const { repo, path } = splitKey(key);
        const f = get().files[key];
        put(repo, { path, content: f.text, sha: f.sha });
      }
      if (add) put(add.repo, { path: add.path, content: useDocStore.getState().markdown });
      if (template) {
        const s = useDocStore.getState();
        const custom = s.customTemplates[s.templateKey];
        const current = await readFile(template, branchOf(template), TEMPLATE_FILE).catch((err) => {
          if (err.status !== 404) throw err;
        });
        put(template, { path: TEMPLATE_FILE, sha: current?.sha,
          content: templateToJson({ name: custom?.name || s.templateKey, base: custom?.base, styles: s.styles }) });
      }

      // pictures pasted into these files go along, beside each file
      for (const list of Object.values(groups)) {
        const added = new Map();
        for (const { path, content } of list) {
          for (const link of pictureLinks(content)) {
            if (!pictures[link]) continue;
            const file = [...folderOf(path), link].join("/");
            added.set(file, { path: file, content: pictures[link].split(",")[1], base64: true });
          }
        }
        list.push(...added.values());
      }

      let url;
      for (const [repo, list] of Object.entries(groups)) {
        const branch = branchOf(repo);
        const done = await call("/api/gh/commit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ repo, branch, message, pullRequest, files: list }),
        });
        url = done.url;
        if (done.pullRequest) continue; // not on this branch yet, so still "changed"
        const files = { ...get().files };
        for (const { path, sha } of done.files) {
          const { content: sent, base64 } = list.find((f) => f.path === path);
          if (base64) continue;
          const key = keyOf(repo, path);
          if (path !== TEMPLATE_FILE) files[key] = { ...(files[key] || { text: sent, branch }), orig: sent, sha };
        }
        set({ files });
        if (get().paths[repo]) await loadTree(repo);
      }
      if (add && !pullRequest) await show(keyOf(add.repo, add.path));
      set({ dialog: "", note: { url, text: pullRequest ? "Pull request opened." : "Pushed to GitHub." } });
    }),
  };
}, {
  name: "md2docs_github",
  storage: createJSONStorage(() => ({
    getItem: loadItem,
    setItem: (key, value) => saveItem(key, value, "your uncommitted edits"),
    removeItem,
  })),
  partialize: ({ login, repos, files, expanded, activeKey, collapsed }) => ({ login, repos, files, expanded, activeKey, collapsed }),
}));

if (typeof window !== "undefined") {
  useDocStore.subscribe((s, prev) => {
    if (s.markdown !== prev.markdown) useGitStore.getState().edit(s.markdown);
  });
}
