/* The only server code in md2docs: "Sign in with GitHub" and the few GitHub
   calls sync needs. The token lives in an encrypted, httpOnly cookie and never
   reaches the page. Everything else is the static site. */

const COOKIE = "md_session";
const STATE = "md_oauth_state";
const MAX_AGE = 60 * 60 * 24 * 14;
const IMAGES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

const configured = (env) => Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.SESSION_SECRET);
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const fail = (message, status = 400) => json({ error: message }, status);

/* ── sealed cookie ───────────────────────────────────────────────────────── */
const toBase64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (s) => Uint8Array.from(atob(s.replace(/\s+/g, "")), (c) => c.charCodeAt(0));

async function key(env) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.SESSION_SECRET));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(env, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), new TextEncoder().encode(JSON.stringify(data)));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(body))}`;
}
async function unseal(env, value) {
  try {
    const [iv, body] = value.split(".").map(fromBase64);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await key(env), body);
    const data = JSON.parse(new TextDecoder().decode(plain));
    return data.until > Date.now() ? data : null;
  } catch {
    return null;
  }
}

const readCookie = (request, name) =>
  (request.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
const cookie = (url, name, value, maxAge) =>
  `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${url.protocol === "https:" ? "; Secure" : ""}`;

/* ── GitHub ──────────────────────────────────────────────────────────────── */
class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function github(env, token, path, init = {}) {
  const res = await fetch((env.GITHUB_API || "https://api.github.com") + path, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: init.accept || "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "md2docs",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
  if (!res.ok) {
    const message = await res.json().then((j) => j.message, () => res.statusText);
    throw new GitHubError(res.status, message || `GitHub ${res.status}`);
  }
  return init.accept ? res : res.json();
}

/* owner/name and file paths go into API addresses, so no climbing out. */
const validRepo = (repo) => /^[\w.-]+\/[\w.-]+$/.test(repo || "") && !repo.split("/").some((p) => p === "." || p === "..");
const validPath = (path) => typeof path === "string" && path.length > 0 && path.length < 400 &&
  !path.split("/").some((p) => !p || p === "." || p === "..");
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");
const contents = (repo, path, ref) => `/repos/${repo}/contents/${encodePath(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;

/* The id git gives a file with this text. */
async function blobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((n) => n.toString(16).padStart(2, "0")).join("");
}

/* One commit with every file, or nothing. A file that is no longer the one
   that was opened (or already exists, for a new one) stops the whole push. */
async function commit(gh, { repo, branch, message, files, pullRequest }) {
  const post = (path, body, method = "POST") => gh(path, { method, body: JSON.stringify(body) });
  const head = (await gh(`/repos/${repo}/git/ref/heads/${encodePath(branch)}`)).object.sha;
  const wanted = [];
  for (const f of files) {
    const current = await gh(contents(repo, f.path, head)).then((x) => x.sha, (err) => {
      if (err.status !== 404) throw err;
    });
    // a pasted picture is named after its contents, so one already there is the same one
    if (f.base64 && current) continue;
    wanted.push(f);
    if (current !== (f.sha || undefined)) {
      throw new GitHubError(409, `${f.path} changed on GitHub since you opened it. Nothing was pushed.`);
    }
  }
  const entries = await Promise.all(wanted.map(async (f) => ({
    path: f.path, mode: "100644", type: "blob",
    ...(f.base64 ? { sha: (await post(`/repos/${repo}/git/blobs`, { content: f.content, encoding: "base64" })).sha } : { content: f.content }),
  })));
  const base = await gh(`/repos/${repo}/git/commits/${head}`);
  const tree = await post(`/repos/${repo}/git/trees`, {
    base_tree: base.tree.sha,
    tree: entries,
  });
  const made = await post(`/repos/${repo}/git/commits`, { message: message.trim(), tree: tree.sha, parents: [head] });
  const done = { files: await Promise.all(wanted.map(async (f, i) => ({ path: f.path, sha: entries[i].sha || await blobSha(f.content) }))) };
  if (!pullRequest) {
    // not forced: GitHub refuses if the branch moved in the meantime
    await post(`/repos/${repo}/git/refs/heads/${encodePath(branch)}`, { sha: made.sha }, "PATCH");
    return { ...done, url: made.html_url };
  }
  const topic = `md2docs/${Date.now().toString(36)}`;
  await post(`/repos/${repo}/git/refs`, { ref: `refs/heads/${topic}`, sha: made.sha });
  const pr = await post(`/repos/${repo}/pulls`, { title: message.trim().split("\n")[0], head: topic, base: branch });
  return { ...done, url: pr.html_url, pullRequest: true };
}

async function api(env, session, url, request) {
  const gh = (path, init) => github(env, session.token, path, init);
  const q = url.searchParams;
  const repo = q.get("repo");

  if (url.pathname === "/api/gh/repos") {
    const list = await gh("/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member");
    return json(list.map((r) => ({ id: r.full_name, private: r.private, branch: r.default_branch, canPush: Boolean(r.permissions?.push) })));
  }

  // pictures referenced by an opened document: /api/gh/raw/owner/name/ref/path
  if (url.pathname.startsWith("/api/gh/raw/")) {
    const [owner, name, ref, ...rest] = url.pathname.slice("/api/gh/raw/".length).split("/").map(decodeURIComponent);
    const path = rest.join("/");
    const type = IMAGES[path.split(".").pop()?.toLowerCase()];
    if (!validRepo(`${owner}/${name}`) || !validPath(path) || !type) return fail("Not a picture", 404);
    const res = await gh(contents(`${owner}/${name}`, path, ref), { accept: "application/vnd.github.raw+json" });
    // a repository's SVG must never run as a page of this site
    return new Response(res.body, { headers: {
      "content-type": type, "x-content-type-options": "nosniff", "cache-control": "private, max-age=60",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    } });
  }

  if (request.method === "POST" && url.pathname === "/api/gh/commit") {
    const b = await request.json().catch(() => null);
    const okFile = (f) => validPath(f?.path) && typeof f.content === "string";
    if (!b || !validRepo(b.repo) || !b.branch || !b.message?.trim() || !Array.isArray(b.files) ||
        !b.files.length || b.files.length > 50 || !b.files.every(okFile)) {
      return fail("Invalid commit request");
    }
    return json(await commit(gh, b));
  }

  if (!validRepo(repo)) return fail("repo is required");
  if (url.pathname === "/api/gh/branches") {
    const list = await gh(`/repos/${repo}/branches?per_page=100`);
    return json(list.map((b) => b.name));
  }
  const ref = q.get("ref");
  if (!ref) return fail("ref is required");
  if (url.pathname === "/api/gh/tree") {
    const t = await gh(`/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
    return json({ paths: t.tree.filter((n) => n.type === "blob").map((n) => n.path), truncated: t.truncated });
  }
  if (url.pathname === "/api/gh/history") {
    const path = q.get("path");
    if (!validPath(path)) return fail("path is required");
    const list = await gh(`/repos/${repo}/commits?${new URLSearchParams({ sha: ref, path, per_page: "30" })}`);
    return json(list.map((c) => ({
      sha: c.sha, message: c.commit.message.split("\n")[0], url: c.html_url,
      author: c.commit.author?.name || "", date: c.commit.author?.date || "",
    })));
  }
  if (url.pathname === "/api/gh/file") {
    const path = q.get("path");
    if (!validPath(path)) return fail("path is required");
    const file = await gh(contents(repo, path, ref));
    if (file.encoding !== "base64") return fail("That file is too large to open (over 1 MB)", 413);
    if (q.get("as") === "dataurl") {
      const type = IMAGES[path.split(".").pop()?.toLowerCase()];
      return type ? json({ dataUrl: `data:${type};base64,${file.content.replace(/\s+/g, "")}` }) : fail("Not a picture");
    }
    return json({ text: new TextDecoder().decode(fromBase64(file.content)), sha: file.sha });
  }
  return fail("Not found", 404);
}

/* ── routes ──────────────────────────────────────────────────────────────── */
async function handle(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
  if (url.pathname === "/api/auth/me") {
    if (!configured(env)) return json({ configured: false });
    const s = await unseal(env, readCookie(request, COOKIE) || "");
    return json({ configured: true, user: s ? { login: s.login, avatar: s.avatar } : null });
  }
  if (!configured(env)) return fail("GitHub sign-in is not set up", 503);
  const web = env.GITHUB_WEB || "https://github.com";
  const callback = `${url.origin}/api/auth/github/callback`;

  if (url.pathname === "/api/auth/github/login") {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join("");
    const q = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: callback, scope: "repo read:user", state });
    return new Response(null, { status: 302, headers: { location: `${web}/login/oauth/authorize?${q}`, "set-cookie": cookie(url, STATE, state, 600) } });
  }

  if (url.pathname === "/api/auth/github/callback") {
    const back = (error) => {
      const headers = new Headers({ location: `/app${error ? `?auth_error=${encodeURIComponent(error)}` : "?github=1"}` });
      headers.append("set-cookie", cookie(url, STATE, "", 0));
      return { status: 302, headers };
    };
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    if (!state || state !== readCookie(request, STATE)) return new Response(null, back("Sign-in expired. Try again."));
    if (!code) return new Response(null, back("Sign-in was cancelled."));
    const res = await fetch(`${web}/login/oauth/access_token`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: callback }),
    });
    const { access_token: token } = await res.json().catch(() => ({}));
    if (!token) return new Response(null, back("GitHub sign-in failed."));
    const user = await github(env, token, "/user");
    const reply = back();
    reply.headers.append("set-cookie", cookie(url, COOKIE, await seal(env, { token, login: user.login, avatar: user.avatar_url, until: Date.now() + MAX_AGE * 1000 }), MAX_AGE));
    return new Response(null, reply);
  }

  // anything that changes something must come from this site itself
  if (request.method !== "GET" && request.headers.get("origin") !== url.origin) return fail("Wrong origin", 403);
  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    return json({ ok: true }, 200, { "set-cookie": cookie(url, COOKIE, "", 0) });
  }
  const session = await unseal(env, readCookie(request, COOKIE) || "");
  if (!session) return fail("Not signed in", 401);
  return api(env, session, url, request);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (err) {
      if (err instanceof GitHubError) {
        const headers = err.status === 401 ? { "set-cookie": cookie(new URL(request.url), COOKIE, "", 0) } : {};
        return json({ error: err.message }, err.status >= 500 ? 502 : err.status, headers);
      }
      console.error(err);
      return fail("Something went wrong", 502);
    }
  },
};
