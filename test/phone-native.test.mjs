import test from "node:test";
import assert from "node:assert/strict";

import { nativeYtdlp } from "../public/js/phone/native.mjs";
import { createEngine } from "../public/js/phone/engine.mjs";
import { memoryStore } from "../public/js/phone/store.mjs";
import { createNdjsonParser } from "../public/js/importstream.mjs";

// The Android app's window.SteleAndroid, as MainActivity answers: events go
// back through scope.steleYtdlpEvent, asynchronously, like evaluateJavascript.
function fakeBridge({ available = true, version = "2026.11.24", download, diagnose, update } = {}) {
  const scope = {};
  const calls = [];
  const later = (fn) => setTimeout(fn, 0);
  const emit = (job, event) => later(() => scope.steleYtdlpEvent(job, event));
  const files = new Map();
  scope.SteleAndroid = {
    ytdlpInfo: () => JSON.stringify({ available, version, abi: "arm64-v8a" }),
    ytdlpDownload(job, url) {
      calls.push(["download", job, url]);
      (download || ((job, url, emit) => {
        emit(job, { type: "started" });
        emit(job, { type: "progress", done: 50, total: 100 });
        emit(job, { type: "progress", done: 100, total: 100 });
        files.set(`${job}.mp4`, new Uint8Array(64).fill(9));
        emit(job, { type: "done", file: `${job}.mp4`, title: "我的影片: 第1集", duration: 3, size: 64 });
      }))(job, url, emit);
    },
    ytdlpForget(job) {
      calls.push(["forget", job]);
      files.delete(`${job}.mp4`);
    },
    ytdlpCancel() {},
    ytdlpDiagnose(job) {
      calls.push(["diagnose", job]);
      (diagnose || ((job, emit) => {
        const steps = [{ name: "Python runs", status: "ok", detail: "3.12" }, { name: "YouTube", status: "failed", detail: "bot check" }];
        for (const step of steps) emit(job, { type: "step", step });
        emit(job, { type: "done", steps });
      }))(job, emit);
    },
    ytdlpUpdate(job) {
      calls.push(["update", job]);
      (update || ((job, emit) => emit(job, { type: "done", before: "2026.11.01", after: "2026.11.24", updated: true })))(job, emit);
    },
  };
  // The app's /__ytdlp/<file>, read by the page.
  scope.fetch = async (url) => {
    calls.push(["fetch", url]);
    const name = decodeURIComponent(String(url).replace("/__ytdlp/", ""));
    return files.has(name) ? new Response(new Blob([files.get(name)], { type: "video/mp4" })) : new Response("", { status: 404 });
  };
  return { scope, calls };
}

test("no bridge, or a build without yt-dlp: nothing on the phone", () => {
  assert.equal(nativeYtdlp({}), null);
  assert.equal(nativeYtdlp(fakeBridge({ available: false }).scope), null);
  assert.equal(nativeYtdlp({ SteleAndroid: { ytdlpInfo: () => "not json" } }), null);
});

test("a download: progress as it goes, then the file, which the app then forgets", async () => {
  const { scope, calls } = fakeBridge();
  const phone = nativeYtdlp(scope);
  const seen = [];
  const got = await phone.download("https://youtu.be/x", { onProgress: (done, total) => seen.push([done, total]) });
  assert.deepEqual(seen, [[50, 100], [100, 100]]);
  assert.equal(got.title, "我的影片: 第1集");
  assert.equal(got.blob.size, 64);
  const job = calls[0][1];
  assert.match(job, /^[A-Za-z0-9_-]{6,64}$/, "a job id the app accepts");
  assert.deepEqual(calls.map((c) => c[0]), ["download", "fetch", "forget"]);
  assert.equal(calls[1][1], `/__ytdlp/${job}.mp4`);
});

test("yt-dlp's error reaches the page as the reason", async () => {
  const { scope } = fakeBridge({ download: (job, url, emit) => emit(job, { type: "error", error: "That video is private." }) });
  await assert.rejects(nativeYtdlp(scope).download("https://youtu.be/x"), /private/);
});

test("checks come step by step; update says what changed", async () => {
  const { scope } = fakeBridge();
  const phone = nativeYtdlp(scope);
  const live = [];
  const steps = await phone.diagnose((s) => live.push(s.name));
  assert.deepEqual(live, ["Python runs", "YouTube"]);
  assert.equal(steps[1].status, "failed");
  assert.deepEqual(await phone.update().then(({ before, after, updated }) => ({ before, after, updated })), { before: "2026.11.01", after: "2026.11.24", updated: true });
});

// ---- Through the engine: a pasted link, imported on the phone -------------

function fakeGroq() {
  return async (url, init) => {
    if (String(url).endsWith("/audio/transcriptions")) {
      return Response.json({ language: "chinese", duration: 3, segments: [{ start: 0, end: 3, text: "我们去银行" }], words: [] });
    }
    const body = JSON.parse(init.body);
    const lines = body.messages[1].content.split("\n");
    const reply = Object.fromEntries(lines.map((l, i) => [String(i + 1), "EN " + l.split(". ").slice(1).join(". ")]));
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  };
}

const holder = (v) => ({ get: () => v, set: (x) => (v = x) });
const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function events(res) {
  const p = createNdjsonParser();
  return [...p.push(await res.text()), ...p.flush()];
}

function engine({ bridge = fakeBridge(), computer = holder(null), key = true } = {}) {
  const store = memoryStore();
  const handle = createEngine({
    store,
    settings: holder(key ? { provider: "groq", apiKey: "gsk_x", model: "m" } : null),
    computer,
    native: () => nativeYtdlp(bridge.scope),
    loadDictionaryText: async () => "我們 我们 [wo3 men5] /we/\n銀行 银行 [yin2 hang2] /bank/\n",
    fetchImpl: fakeGroq(),
    sleep: async () => {},
    objectUrl: (blob) => `blob:fake/${blob.size}`,
  });
  return { handle, store, bridge };
}

test("a pasted link on the Android app: downloaded here, heard, translated, kept — no computer", async () => {
  const { handle, store, bridge } = engine();
  const res = await handle("/api/import-url", post({ url: " https://youtu.be/x ", translateTo: "en" }));
  assert.equal(res.status, 200);
  const all = await events(res);
  assert.ok(all.some((e) => e.message === "Downloading on this phone…" && e.done === 50 && e.total === 100));
  const done = all.at(-1);
  assert.equal(done.stage, "done", JSON.stringify(all));
  assert.equal(done.url, "https://youtu.be/x", "the link, not a file name");
  assert.equal(done.title, "我的影片: 第1集", "yt-dlp's title, as it is");
  assert.match(done.subtitles, /我們去銀行/);
  assert.match(done.translation, /EN 我們去銀行/);
  assert.equal((await store.getMedia(done.libraryId)).size, 64, "the video stays on the phone");
  assert.equal(bridge.calls[0][2], "https://youtu.be/x");
});

test("the phone's own yt-dlp comes before a linked computer", async () => {
  const { handle, bridge } = engine({ computer: holder({ url: "https://pc.tail1.ts.net", token: "t".repeat(43) }) });
  const all = await events(await handle("/api/import-url", post({ url: "https://youtu.be/x" })));
  assert.equal(all.at(-1).stage, "done");
  assert.equal(bridge.calls[0][0], "download");
});

test("a failed download ends the import with yt-dlp's reason", async () => {
  const bridge = fakeBridge({ download: (job, url, emit) => emit(job, { type: "error", error: "YouTube wants this phone to sign in" }) });
  const all = await events(await engine({ bridge }).handle("/api/import-url", post({ url: "https://youtu.be/x" })));
  assert.deepEqual(all.at(-1), { stage: "error", error: "YouTube wants this phone to sign in" });
});

test("no Groq key: said before anything downloads", async () => {
  const { handle, bridge } = engine({ key: false });
  const res = await handle("/api/import-url", post({ url: "https://youtu.be/x" }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Groq key/);
  assert.equal(bridge.calls.length, 0);
});

test("/api/ytdlp: what's on the phone, the checks, the update; nothing in a browser", async () => {
  const { handle } = engine();
  assert.deepEqual(await (await handle("/api/ytdlp")).json(), { available: true, version: "2026.11.24", abi: "arm64-v8a" });
  const checks = await (await handle("/api/ytdlp", post({ action: "diagnose" }))).json();
  assert.equal(checks.steps.length, 2);
  const updated = await (await handle("/api/ytdlp", post({ action: "update" }))).json();
  assert.equal(updated.updated, true);
  const browser = createEngine({ store: memoryStore(), settings: holder(null) });
  assert.deepEqual(await (await browser("/api/ytdlp")).json(), { available: false });
});
