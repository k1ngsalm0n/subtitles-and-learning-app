import test from "node:test";
import assert from "node:assert/strict";

import { createEngine } from "../public/js/phone/engine.mjs";
import { memoryStore } from "../public/js/phone/store.mjs";
import { readLinkHash, validComputer, localComputer, NOT_LINKED, UNREACHABLE } from "../public/js/phone/remote.mjs";
import { createNdjsonParser } from "../public/js/importstream.mjs";

const PC = { url: "https://pc.tail1.ts.net", token: "t".repeat(43) };
const ID = "0123456789abcdef0123456789abcdef";
const hashFor = (offer) => `#link=${Buffer.from(JSON.stringify(offer)).toString("base64url")}`;

function holder(initial = null) {
  let value = initial;
  return { get: () => value, set: (v) => (value = v) };
}

// The computer, as the phone sees it through Tailscale.
function fakeComputer({ stream, entry, video = new Uint8Array([1, 2, 3, 4]), status = () => 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    const code = status(url);
    if (code !== 200) return Response.json({ error: "refused" }, { status: code });
    const path = new URL(url).pathname;
    if (path === "/api/import-url") {
      const lines = (stream ?? [
        { stage: "working", message: "Downloading…", done: 1, total: 2 },
        { stage: "partial", subtitles: "1\n…" },
        { stage: "done", libraryId: ID, title: "A song", videoUrl: `/videos/${ID}.mp4` },
      ]).map((e) => `${JSON.stringify(e)}\n`);
      // Cut mid-line, as a network does.
      const text = lines.join("");
      const half = Math.floor(text.length / 2);
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(text.slice(0, half)));
            c.enqueue(new TextEncoder().encode(text.slice(half)));
            c.close();
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    }
    if (path === `/api/library/${ID}`) {
      return Response.json(entry ?? { id: ID, title: "A song", subtitles: "1\n00:00:00,000 --> 00:00:01,000\n你好\n", translation: "hello", words: [], language: "zh", videoUrl: `/videos/${ID}.mp4`, duration: 60 });
    }
    if (path === `/videos/${ID}.mp4`) return new Response(video, { headers: { "Content-Type": "video/mp4", "Content-Length": String(video.length) } });
    if (path === "/api/link") return Response.json({ ok: true, name: "desk" });
    return Response.json({ error: "no" }, { status: 404 });
  };
  return { fetchImpl, calls };
}

function engine({ computer = holder(PC), pc = fakeComputer(), store = memoryStore() } = {}) {
  const handle = createEngine({
    store,
    settings: holder({ provider: "groq", apiKey: "gsk_x", model: "m" }),
    computer,
    loadDictionaryText: async () => "",
    fetchImpl: pc.fetchImpl,
    objectUrl: (blob) => `blob:fake/${blob.size}`,
    now: () => 1000,
  });
  return { handle, pc, store, computer };
}

const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function events(response) {
  const parser = createNdjsonParser();
  return [...parser.push(await response.text()), ...parser.flush()];
}

test("the QR code's hash is read; only an https ts.net address with a token is taken", () => {
  assert.deepEqual(readLinkHash(hashFor({ u: "https://pc.tail1.ts.net", t: PC.token })), PC);
  assert.deepEqual(readLinkHash(hashFor({ u: "https://pc.tail1.ts.net/some/path", t: PC.token })), PC, "the origin only");
  assert.equal(readLinkHash(hashFor({ u: "http://pc.tail1.ts.net", t: PC.token })), null, "not https");
  assert.equal(readLinkHash(hashFor({ u: "https://evil.example", t: PC.token })), null, "not the tailnet");
  assert.equal(readLinkHash(hashFor({ u: "https://pc.tail1.ts.net.evil.example", t: PC.token })), null);
  assert.equal(readLinkHash(hashFor({ u: "https://pc.tail1.ts.net", t: "short" })), null);
  assert.equal(readLinkHash("#link=???"), null);
  assert.equal(readLinkHash("#stroke"), null);
  assert.equal(readLinkHash(""), null);
  assert.equal(validComputer(null), null);
});

test("the link is kept in localStorage and a damaged one reads as none", () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  const computer = localComputer(storage);
  assert.equal(computer.get(), null);
  computer.set(PC);
  assert.deepEqual(computer.get(), PC);
  data.set("stele.phone.computer", JSON.stringify({ url: "https://evil.example", token: PC.token }));
  assert.equal(computer.get(), null);
  computer.set(null);
  assert.equal(data.size, 0);
});

test("unlinked, a link says how to link", async () => {
  const { handle } = engine({ computer: holder(null) });
  const res = await handle("/api/import-url", post({ url: "https://youtu.be/x" }));
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, NOT_LINKED);
});

test("linked, the computer imports it and the phone keeps the video and subtitles", async () => {
  const { handle, pc, store } = engine();
  const res = await handle("/api/import-url", post({ url: " https://youtu.be/x ", translateTo: "en" }));
  assert.equal(res.status, 200);
  const all = await events(res);
  assert.ok(all.some((e) => e.message === "Downloading…" && e.done === 1), "the computer's progress comes through");
  assert.ok(!all.some((e) => e.stage === "partial"), "provisional lines aren't passed on");
  assert.ok(all.some((e) => e.message === "Copying the video to this phone…" || e.message === "Copying it to this phone…"));
  const done = all.at(-1);
  assert.equal(done.stage, "done");
  assert.equal(done.libraryId, ID);
  assert.equal(done.translation, "hello");

  const sent = pc.calls[0];
  assert.equal(sent.url, `${PC.url}/api/import-url`);
  assert.equal(sent.init.headers["X-Stele-Link"], PC.token);
  assert.equal(sent.init.credentials, "omit");
  assert.deepEqual(JSON.parse(sent.init.body), { url: "https://youtu.be/x", translateTo: "en" });
  assert.ok(pc.calls.every((c) => c.init.headers["X-Stele-Link"] === PC.token), "every request carries the token");

  const kept = await store.getEntry(ID);
  assert.equal(kept.videoUrl, "", "the phone's own copy, not the computer's address");
  assert.equal(kept.fromComputer, true);
  assert.equal((await store.getMedia(ID)).size, 4);

  // It opens like any video saved on the phone, with the computer gone.
  const { handle: offline } = engine({ store, pc: fakeComputer({ status: () => 500 }) });
  const opened = await (await offline(`/api/library/${ID}`)).json();
  assert.equal(opened.videoUrl, "blob:fake/4");
  assert.equal(opened.subtitles.includes("你好"), true);
});

test("the computer's own error ends the import with it", async () => {
  const pc = fakeComputer({ stream: [{ stage: "working", message: "Downloading…" }, { stage: "error", error: "That video is private." }] });
  const { handle, store } = engine({ pc });
  const all = await events(await handle("/api/import-url", post({ url: "https://youtu.be/x" })));
  assert.deepEqual(all.at(-1), { stage: "error", error: "That video is private." });
  assert.equal(await store.getEntry(ID), null);
});

test("a stream that stops without a result is an error, not a hang", async () => {
  const { handle } = engine({ pc: fakeComputer({ stream: [{ stage: "working", message: "Downloading…" }] }) });
  const all = await events(await handle("/api/import-url", post({ url: "https://youtu.be/x" })));
  assert.equal(all.at(-1).stage, "error");
  assert.match(all.at(-1).error, /stopped answering/);
});

test("refused or unreachable: the reason, as an import error the queue shows", async () => {
  const refused = engine({ pc: fakeComputer({ status: () => 403 }) });
  const r = await refused.handle("/api/import-url", post({ url: "https://youtu.be/x" }));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, "refused");

  const gone = engine({ pc: { fetchImpl: async () => { throw new TypeError("Failed to fetch"); } } });
  const g = await gone.handle("/api/import-url", post({ url: "https://youtu.be/x" }));
  assert.equal(g.status, 502);
  assert.equal((await g.json()).error, UNREACHABLE);
});

test("no room for the video: the subtitles are kept and it says so", async () => {
  const store = memoryStore();
  store.putMedia = async () => {
    throw new Error("QuotaExceededError");
  };
  const { handle } = engine({ store });
  const all = await events(await handle("/api/import-url", post({ url: "https://youtu.be/x" })));
  assert.ok(all.some((e) => /out of room/.test(e.message || "")));
  assert.equal(all.at(-1).stage, "done");
  assert.ok(await store.getEntry(ID));
});

test("only a link is sent on", async () => {
  const { handle, pc } = engine();
  const res = await handle("/api/import-url", post({ url: "file:///etc/passwd" }));
  assert.equal(res.status, 400);
  assert.equal(pc.calls.length, 0);
});

test("/api/link: whether the computer answers, and unlinking", async () => {
  const { handle, computer } = engine();
  assert.deepEqual(await (await handle("/api/link")).json(), { linked: true, url: PC.url, reachable: true, name: "desk", error: "" });
  const down = engine({ pc: { fetchImpl: async () => { throw new TypeError("offline"); } } });
  const status = await (await down.handle("/api/link")).json();
  assert.equal(status.reachable, false);
  assert.equal(status.error, UNREACHABLE);
  await handle("/api/link", { method: "DELETE" });
  assert.equal(computer.get(), null);
  assert.deepEqual(await (await handle("/api/link")).json(), { linked: false });
});

test("the Android app is handed the same offer the QR code carried", async () => {
  const { linkOffer, appLinkUrl } = await import("../public/js/phone/remote.mjs");
  const offer = Buffer.from(JSON.stringify({ u: "https://pc.tail1.ts.net", t: "a".repeat(43) })).toString("base64url");
  assert.equal(linkOffer(`#link=${offer}`), offer);
  assert.equal(linkOffer("#link=bm90LWpzb24"), "");
  assert.equal(
    appLinkUrl(offer, "https://x.github.io/app/"),
    `intent://link/${offer}#Intent;scheme=stele;package=app.stele;S.browser_fallback_url=https%3A%2F%2Fx.github.io%2Fapp%2F;end`,
  );
});
