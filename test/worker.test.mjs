import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const env = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret", SESSION_SECRET: "s".repeat(32), ASSETS: { fetch: async () => new Response("site") } };
const site = "https://md2docs.test";
const call = (path, init, e = env) => worker.fetch(new Request(site + path, init), e);

/* Stands in for github.com and its API. */
function fakeGitHub(t, seen = []) {
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    seen.push({ url: String(url), init });
    const reply = (data) => new Response(JSON.stringify(data));
    if (String(url).endsWith("/access_token")) return reply({ access_token: "gho_token" });
    if (String(url).endsWith("/user")) return reply({ login: "sam", avatar_url: "" });
    return new Response("<svg onload=alert(1)>");
  });
  return seen;
}

async function signIn() {
  const login = await call("/api/auth/github/login");
  const state = new URL(login.headers.get("location")).searchParams.get("state");
  const done = await call(`/api/auth/github/callback?code=c&state=${state}`, { headers: { cookie: `md_oauth_state=${state}` } });
  return done.headers.getSetCookie().find((c) => c.startsWith("md_session=")).split(";")[0];
}

test("without keys the site works and sign-in is off", async () => {
  const bare = { ASSETS: env.ASSETS };
  assert.deepEqual(await (await call("/api/auth/me", {}, bare)).json(), { configured: false });
  assert.equal((await call("/api/gh/repos", {}, bare)).status, 503);
  assert.equal(await (await call("/dashboard", {}, bare)).text(), "site");
});

test("the token stays in a sealed cookie and requests need it", async (t) => {
  fakeGitHub(t);
  assert.equal((await call("/api/gh/repos")).status, 401);
  assert.equal((await call("/api/gh/repos", { headers: { cookie: "md_session=forged.value" } })).status, 401);
  const forged = await call("/api/auth/github/callback?code=c&state=x", { headers: { cookie: "md_oauth_state=y" } });
  assert.ok(!forged.headers.getSetCookie().some((c) => c.startsWith("md_session=")));

  const session = await signIn();
  assert.ok(!session.includes("gho_token"));
  const me = await (await call("/api/auth/me", { headers: { cookie: session } })).json();
  assert.deepEqual(me.user, { login: "sam", avatar: "" });
});

test("writes are same-origin only, and repository files can't run as pages", async (t) => {
  const seen = fakeGitHub(t);
  const cookie = await signIn();
  const body = JSON.stringify({ repo: "a/b", branch: "main", message: "m", files: [{ path: "x.md", content: "c" }] });
  const cross = await call("/api/gh/commit", { method: "POST", headers: { cookie, origin: "https://evil.test" }, body });
  assert.equal(cross.status, 403);

  const image = await call("/api/gh/raw/a/b/main/logo.svg", { headers: { cookie } });
  assert.equal(image.headers.get("content-type"), "image/svg+xml");
  assert.match(image.headers.get("content-security-policy"), /sandbox/);
  assert.equal((await call("/api/gh/raw/a/b/main/page.html", { headers: { cookie } })).status, 404);

  const before = seen.length;
  for (const path of ["/api/gh/branches?repo=../x", "/api/gh/file?repo=a/b&ref=main&path=..%2F..%2Fsecret", "/api/gh/raw/a/b/main/..%2F..%2Fx.png"]) {
    assert.ok((await call(path, { headers: { cookie } })).status >= 400, path);
  }
  assert.equal(seen.length, before);
});

test("a push is one commit, and a file changed on GitHub stops all of it", async (t) => {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const path = new URL(url).pathname;
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (path.endsWith("/access_token")) return reply({ access_token: "gho_token" });
    if (path === "/user") return reply({ login: "sam", avatar_url: "" });
    if (init.method) writes.push([init.method, path, JSON.parse(init.body)]);
    if (path.includes("/git/ref/heads/")) return reply({ object: { sha: "head" } });
    if (path.includes("/contents/a.md")) return reply({ sha: "old" });
    if (path.includes("/contents/")) return reply({ message: "Not Found" }, 404);
    return reply({ sha: "made", tree: { sha: "base" }, html_url: "u" });
  });
  const cookie = await signIn();
  writes.length = 0; // signing in posts too
  const push = (files) => call("/api/gh/commit", { method: "POST", headers: { cookie, origin: site },
    body: JSON.stringify({ repo: "a/b", branch: "main", message: "m", files }) });

  const stale = await push([{ path: "new.md", content: "n" }, { path: "a.md", content: "c", sha: "older" }]);
  assert.equal(stale.status, 409);
  assert.equal(writes.length, 0);

  const ok = await (await push([{ path: "a.md", content: "hello\n", sha: "old" }, { path: "new.md", content: "n" }])).json();
  assert.equal(ok.files[0].sha, "ce013625030ba8dba906f756967f9e9ca394464a"); // git hash-object
  assert.deepEqual(writes.map((w) => w[0]), ["POST", "POST", "PATCH"]);
  assert.equal(writes[0][2].tree.length, 2);

  // a pasted picture is uploaded as bytes, and left alone when already there
  writes.length = 0;
  await push([{ path: "i/new.png", content: "aGk=", base64: true }, { path: "a.md", content: "aGk=", base64: true }]);
  assert.deepEqual(writes[0][2], { content: "aGk=", encoding: "base64" });
  assert.deepEqual(writes[1][2].tree, [{ path: "i/new.png", mode: "100644", type: "blob", sha: "made" }]);
});
