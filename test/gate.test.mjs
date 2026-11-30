import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  checkRequest,
  isLoopbackHost,
  isTailnetHost,
  isProxied,
  fromLoopback,
  tokenMatches,
  pairToken,
  pairTokenFile,
  forgetPairToken,
  linkToken,
  linkTokenFile,
  isLinkRoute,
  PAIR_COOKIE,
} from "../server/gate.mjs";
import { pagesUrl, linkUrl } from "../server/link.mjs";

const PORT = 3000;
const TS = "pc.tail1.ts.net";
const TOKEN = "a".repeat(43);
const opts = { port: PORT, tailnetName: TS, token: TOKEN };

const req = (method, url, headers = {}) => ({ method, url, headers });
const json = { "content-type": "application/json" };

test("the computer itself: loopback names on this port, or none", () => {
  assert.ok(isLoopbackHost("localhost:3000", PORT));
  assert.ok(isLoopbackHost("127.0.0.1:3000", PORT));
  assert.ok(isLoopbackHost("[::1]:3000", PORT));
  assert.ok(isLoopbackHost("LOCALHOST", PORT));
  assert.ok(!isLoopbackHost("localhost:3100", PORT), "another port is another app");
  assert.ok(!isLoopbackHost("localhost.evil.example:3000", PORT));
  assert.ok(!isLoopbackHost("", PORT));
  assert.ok(!isLoopbackHost(undefined, PORT));
});

test("the tailnet: only this machine's ts.net name, on 443 or no port", () => {
  assert.ok(isTailnetHost("pc.tail1.ts.net", TS));
  assert.ok(isTailnetHost("PC.tail1.ts.net:443", TS));
  assert.ok(!isTailnetHost("pc.tail1.ts.net:3000", TS));
  assert.ok(!isTailnetHost("other.tail1.ts.net", TS));
  assert.ok(!isTailnetHost("pc.tail1.ts.net", ""), "no tailnet, no tailnet hosts");
});

test("DNS rebinding: a page under its own name is refused, even for a GET", () => {
  for (const host of ["evil.example:3000", "rebind.evil.example", "127.0.0.1.nip.io:3000", ""]) {
    const verdict = checkRequest(req("GET", "/api/cookies", { host }), opts);
    assert.equal(verdict.ok, false, host);
    assert.equal(verdict.status, 403, host);
  }
});

test("reading from the computer itself is allowed", () => {
  assert.ok(checkRequest(req("GET", "/api/backups", { host: "localhost:3000" }), opts).ok);
  assert.ok(checkRequest(req("HEAD", "/", { host: "127.0.0.1:3000" }), opts).ok);
});

test("a cross-site POST is refused, whatever it sends", () => {
  const verdict = checkRequest(
    req("POST", "/api/backup", { host: "localhost:3000", origin: "https://evil.example", ...json }),
    opts,
  );
  assert.equal(verdict.status, 403);
  const nullOrigin = checkRequest(req("POST", "/api/backup", { host: "localhost:3000", origin: "null", ...json }), opts);
  assert.equal(nullOrigin.status, 403, "a sandboxed frame says Origin: null");
  const otherPort = checkRequest(
    req("POST", "/api/backup", { host: "localhost:3000", origin: "http://localhost:8080", ...json }),
    opts,
  );
  assert.equal(otherPort.status, 403, "another app on this computer is another site");
  const del = checkRequest(req("DELETE", "/api/library/x", { host: "localhost:3000", origin: "https://evil.example" }), opts);
  assert.equal(del.status, 403);
});

test("a form post (text/plain) is refused even without an Origin", () => {
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""]) {
    const verdict = checkRequest(req("POST", "/api/speak", { host: "localhost:3000", "content-type": type }), opts);
    assert.equal(verdict.status, 415, type || "(none)");
  }
});

test("the app's own POSTs, DELETEs and tools on this machine pass", () => {
  const same = { host: "localhost:3000", origin: "http://localhost:3000" };
  assert.ok(checkRequest(req("POST", "/api/backup", { ...same, ...json }), opts).ok);
  assert.ok(checkRequest(req("POST", "/api/sync", { ...same, "content-type": "application/json; charset=utf-8" }), opts).ok);
  assert.ok(checkRequest(req("DELETE", "/api/library/abc", same), opts).ok, "DELETE carries no body");
  assert.ok(checkRequest(req("POST", "/api/translate", { host: "127.0.0.1:3000", ...json }), opts).ok, "curl, no Origin");
});

test("the screenshot upload is the one body that isn't JSON — but still same-origin only", () => {
  const same = { host: "localhost:3000", origin: "http://localhost:3000" };
  assert.ok(checkRequest(req("POST", "/api/ocr-image", { ...same, "content-type": "image/png" }), opts).ok);
  const cross = checkRequest(
    req("POST", "/api/ocr-image", { host: "localhost:3000", origin: "https://evil.example", "content-type": "image/png" }),
    opts,
  );
  assert.equal(cross.status, 403);
});

test("over Tailscale, a device without the pairing cookie is refused", () => {
  for (const cookie of [undefined, "", `${PAIR_COOKIE}=wrong`, `${PAIR_COOKIE}=${TOKEN}x`, `other=${TOKEN}`]) {
    const verdict = checkRequest(req("GET", "/", { host: TS, ...(cookie !== undefined && { cookie }) }), opts);
    assert.equal(verdict.ok, false, String(cookie));
    assert.equal(verdict.status, 403, String(cookie));
    assert.match(verdict.error, /QR code/);
  }
});

test("over Tailscale, the pairing cookie lets a device in", () => {
  const headers = { host: TS, cookie: `theme=dark; ${PAIR_COOKIE}=${TOKEN}` };
  assert.ok(checkRequest(req("GET", "/api/sync/events?device=x", headers), opts).ok);
  assert.ok(
    checkRequest(req("POST", "/api/sync", { ...headers, origin: `https://${TS}`, ...json }), opts).ok,
    "the phone's page is same-origin with its own host",
  );
  const cross = checkRequest(req("POST", "/api/sync", { ...headers, origin: "https://evil.example", ...json }), opts);
  assert.equal(cross.status, 403, "paired doesn't excuse a cross-site request");
});

test("a valid ?pair= is traded for a cookie and stripped from the address", () => {
  const verdict = checkRequest(req("GET", `/?pair=${TOKEN}&view=cards`, { host: TS }), opts);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.redirect, "/?view=cards");
  assert.match(verdict.setCookie, new RegExp(`^${PAIR_COOKIE}=${TOKEN};`));
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) assert.ok(verdict.setCookie.includes(flag), flag);

  const bare = checkRequest(req("GET", `/?pair=${TOKEN}`, { host: TS }), opts);
  assert.equal(bare.redirect, "/");
});

test("a wrong or stale ?pair= is refused, not redirected", () => {
  for (const pair of ["", "nope", TOKEN.slice(1)]) {
    const verdict = checkRequest(req("GET", `/?pair=${pair}`, { host: TS }), opts);
    assert.equal(verdict.status, 403, pair);
    assert.equal(verdict.redirect, undefined);
  }
});

test("the computer itself needs no token, and ?pair= there is just ignored", () => {
  assert.ok(checkRequest(req("GET", "/", { host: "localhost:3000" }), { port: PORT, tailnetName: "", token: "" }).ok);
  assert.ok(checkRequest(req("GET", "/?pair=whatever", { host: "localhost:3000" }), opts).ok);
});

test("tokenMatches: never true for empty, and length-safe", () => {
  assert.ok(tokenMatches(TOKEN, TOKEN));
  assert.ok(!tokenMatches("", ""));
  assert.ok(!tokenMatches("abc", TOKEN));
  assert.ok(!tokenMatches(undefined, TOKEN));
});

test("the pairing token is made once, kept 0600, and reused", async () => {
  process.env.STELE_PREFS_DIR = await mkdtemp(join(tmpdir(), "stele-gate-"));
  forgetPairToken();
  const first = await pairToken();
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await readFile(pairTokenFile(), "utf8")).trim(), first);
  assert.equal((await stat(pairTokenFile())).mode & 0o777, 0o600);
  forgetPairToken();
  assert.equal(await pairToken(), first, "survives a restart");
  delete process.env.STELE_PREFS_DIR;
  forgetPairToken();
});

test("a proxied request is another device, even with a loopback Host", () => {
  const proxyHeaders = [
    { "x-forwarded-for": "100.101.102.103" },
    { "x-forwarded-host": TS },
    { forwarded: "for=100.101.102.103;proto=https" },
    { "tailscale-user-login": "someone@example.com" },
  ];
  for (const extra of proxyHeaders) {
    const headers = { host: "127.0.0.1:3000", ...extra };
    const name = Object.keys(extra)[0];
    assert.ok(isProxied({ headers }), name);
    assert.ok(!fromLoopback({ headers }, PORT), name);
    const verdict = checkRequest(req("GET", "/api/cookies", headers), opts);
    assert.equal(verdict.status, 403, `${name}: refused without pairing`);
    assert.match(verdict.error, /QR code/, name);
  }
  assert.ok(fromLoopback({ headers: { host: "localhost:3000" } }, PORT));
});

test("a proxied loopback request with the pairing cookie gets in, and its page may POST", () => {
  const headers = {
    host: "127.0.0.1:3000",
    "x-forwarded-for": "100.101.102.103",
    "x-forwarded-host": TS,
    cookie: `${PAIR_COOKIE}=${TOKEN}`,
  };
  assert.ok(checkRequest(req("GET", "/", headers), opts).ok);
  assert.ok(checkRequest(req("POST", "/api/sync", { ...headers, origin: `https://${TS}`, ...json }), opts).ok);
  const cross = checkRequest(req("POST", "/api/sync", { ...headers, origin: "https://evil.example", ...json }), opts);
  assert.equal(cross.status, 403);
});

test("a chosen video's bytes may be posted as they are, from the app's own page only", () => {
  const same = { host: "localhost:3000", origin: "http://localhost:3000" };
  assert.ok(checkRequest(req("POST", "/api/import-file", { ...same, "content-type": "video/mp4" }), opts).ok);
  const cross = checkRequest(
    req("POST", "/api/import-file", { host: "localhost:3000", origin: "https://evil.example", "content-type": "video/mp4" }),
    opts,
  );
  assert.equal(cross.status, 403);
});

// ---- The phone edition, linked (rule 4) -----------------------------------

const LINK = "b".repeat(43);
const linked = { ...opts, linkToken: LINK };
// What arrives through `tailscale serve` from the phone edition's page.
const fromPages = { host: TS, "x-forwarded-for": "100.1.2.3", origin: "https://someone.github.io" };
const ID = "0123456789abcdef0123456789abcdef";

test("only link import, a saved video and its file are link routes", () => {
  assert.ok(isLinkRoute("POST", "/api/import-url"));
  assert.ok(isLinkRoute("GET", `/api/library/${ID}`));
  assert.ok(isLinkRoute("GET", `/videos/${ID}.mp4`));
  assert.ok(isLinkRoute("GET", "/api/link"));
  assert.ok(!isLinkRoute("DELETE", `/api/library/${ID}`), "deleting stays the paired page's");
  assert.ok(!isLinkRoute("GET", "/api/library/../../etc"));
  assert.ok(!isLinkRoute("GET", "/videos/../secret.mp4"));
  for (const path of ["/api/llm", "/api/cookies", "/api/backup", "/api/sync", "/api/import-file", "/api/tailscale"]) {
    assert.ok(!isLinkRoute("GET", path) && !isLinkRoute("POST", path), path);
  }
});

test("a linked phone edition may import a link and fetch the result, from another site", () => {
  const h = { ...fromPages, "x-stele-link": LINK };
  const post = checkRequest(req("POST", "/api/import-url", { ...h, ...json }), linked);
  assert.deepEqual(post, { ok: true, cors: true });
  assert.ok(checkRequest(req("GET", `/api/library/${ID}`, h), linked).ok);
  assert.ok(checkRequest(req("GET", `/videos/${ID}.webm`, h), linked).ok);
  assert.equal(checkRequest(req("POST", "/api/import-url", h), linked).status, 415, "still JSON only");
});

test("the link token opens nothing else", () => {
  const h = { ...fromPages, "x-stele-link": LINK };
  for (const [method, path] of [["GET", "/api/cookies"], ["POST", "/api/llm"], ["GET", "/api/llm"], ["DELETE", `/api/library/${ID}`], ["POST", "/api/sync"]]) {
    const verdict = checkRequest(req(method, path, { ...h, ...json }), linked);
    assert.equal(verdict.ok, false, `${method} ${path}`);
    assert.equal(verdict.status, 403, `${method} ${path}`);
  }
});

test("a wrong or missing link token is refused, readably", () => {
  const wrong = checkRequest(req("POST", "/api/import-url", { ...fromPages, ...json, "x-stele-link": "c".repeat(43) }), linked);
  assert.equal(wrong.status, 403);
  assert.ok(wrong.cors, "the phone can read why");
  assert.match(wrong.error, /Link it again/);
  assert.equal(checkRequest(req("POST", "/api/import-url", { ...fromPages, ...json, "x-stele-link": "" }), linked).status, 403);
  assert.equal(checkRequest(req("POST", "/api/import-url", { ...fromPages, ...json, "x-stele-link": LINK }), opts).status, 403, "no token on file, nothing matches");
  // No header: the ordinary rules, and another site's page is refused.
  assert.equal(checkRequest(req("POST", "/api/import-url", { ...fromPages, ...json }), linked).status, 403);
});

test("a preflight for a link route is answered; any other is not", () => {
  const pre = (path, method = "POST") => checkRequest(req("OPTIONS", path, { ...fromPages, "access-control-request-method": method }), linked);
  assert.equal(pre("/api/import-url").preflight, true);
  assert.equal(pre(`/videos/${ID}.mp4`, "GET").preflight, true);
  assert.ok(!pre("/api/llm").preflight);
  assert.ok(!pre(`/api/library/${ID}`, "DELETE").preflight);
});

test("links are a tailnet thing: on loopback the header changes nothing", () => {
  const verdict = checkRequest(
    req("POST", "/api/import-url", { host: "localhost:3000", origin: "https://someone.github.io", "x-stele-link": LINK, ...json }),
    linked,
  );
  assert.equal(verdict.status, 403);
});

test("the link token is its own file, apart from the pairing token", async () => {
  const home = await mkdtemp(join(tmpdir(), "stele-link-"));
  const before = process.env.STELE_PREFS_DIR;
  process.env.STELE_PREFS_DIR = home;
  try {
    forgetPairToken();
    const link = await linkToken();
    const pair = await pairToken();
    assert.notEqual(link, pair);
    assert.equal((await readFile(linkTokenFile(), "utf8")).trim(), link);
    assert.equal((await stat(linkTokenFile())).mode & 0o777, 0o600);
  } finally {
    forgetPairToken();
    if (before === undefined) delete process.env.STELE_PREFS_DIR;
    else process.env.STELE_PREFS_DIR = before;
  }
});

test("the phone edition's address comes from the GitHub remote", () => {
  assert.equal(pagesUrl("git@github.com:Someone/stele.git"), "https://someone.github.io/stele/");
  assert.equal(pagesUrl("https://github.com/someone/stele"), "https://someone.github.io/stele/");
  assert.equal(pagesUrl("https://gitlab.com/someone/stele.git"), "");
  assert.equal(pagesUrl(""), "");
});

test("the link QR code carries the computer's address and the token in the hash", async () => {
  const home = await mkdtemp(join(tmpdir(), "stele-link-"));
  const before = process.env.STELE_PREFS_DIR;
  process.env.STELE_PREFS_DIR = home;
  try {
    forgetPairToken();
    const url = await linkUrl(`https://${TS}/`, { phoneUrl: "https://someone.github.io/stele/" });
    const [page, hash] = url.split("#link=");
    assert.equal(page, "https://someone.github.io/stele/");
    assert.deepEqual(JSON.parse(Buffer.from(hash, "base64url").toString()), { u: `https://${TS}`, t: await linkToken() });
    assert.equal(await linkUrl(`https://${TS}/`, { phoneUrl: "" }), "");
  } finally {
    forgetPairToken();
    if (before === undefined) delete process.env.STELE_PREFS_DIR;
    else process.env.STELE_PREFS_DIR = before;
  }
});
