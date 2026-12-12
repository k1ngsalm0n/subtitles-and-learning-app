import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  STUDY_THEMES, KINDS, LEVELS, STUDY_KEY,
  readStudy, writeStudy, itemsFor, thumbFor, webPage, learnPlan, fileName, sourceFor, download, themeVars, minutesLabel,
} from "../public/js/phone/discover.mjs";

const catalogue = JSON.parse(readFileSync(new URL("../public/data/discover.json", import.meta.url)));
const languages = JSON.parse(readFileSync(new URL("../public/data/languages.json", import.meta.url)));

function memory(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), data };
}

test("every offered language has something of every kind to learn from, and a look", () => {
  const offered = languages.languages.filter((l) => l.offered).map((l) => l.code).sort();
  assert.deepEqual(Object.keys(catalogue.languages).sort(), offered);
  for (const code of offered) {
    assert.ok(STUDY_THEMES[code], `${code} has a look`);
    for (const kind of KINDS) assert.ok(itemsFor(catalogue, code, { kind: kind.id }).length, `${code} has ${kind.id}`);
  }
});

test("every item is well formed: a kind, a level, a length, and one place to get it", () => {
  const kinds = KINDS.map((k) => k.id);
  for (const [code, items] of Object.entries(catalogue.languages)) {
    for (const item of items) {
      const where = `${code} “${item.title}”`;
      assert.ok(kinds.includes(item.kind), where);
      assert.ok(LEVELS.includes(item.level), where);
      assert.ok(item.title && item.by, where);
      assert.ok(Number.isInteger(item.minutes) && item.minutes > 0, where);
      assert.ok(Boolean(item.youtube) !== Boolean(item.audio), `${where}: a video or a recording, not both`);
      if (item.youtube) assert.match(item.youtube, /^[A-Za-z0-9_-]{11}$/, where);
      if (item.audio) {
        // archive.org is the one host known to let a phone's page download.
        assert.match(item.audio, /^https:\/\/archive\.org\/download\/[^/]+\/[^/]+\.mp3$/, where);
        assert.ok(item.audio.includes(`/download/${item.archive}/`), `${where}: its archive id matches`);
      }
    }
    const ids = items.map((i) => i.youtube || i.audio);
    assert.equal(new Set(ids).size, ids.length, `${code}: nothing twice`);
  }
});

test("the language studied: the reader's choice, else the app's, else the first there's something for", () => {
  assert.equal(readStudy(memory({ [STUDY_KEY]: "fr" }), catalogue, "zh"), "fr");
  assert.equal(readStudy(memory({ [STUDY_KEY]: "xx" }), catalogue, "de"), "de", "a language with nothing falls back");
  assert.equal(readStudy(memory(), catalogue, "pl"), Object.keys(catalogue.languages)[0]);
  assert.equal(readStudy(memory(), null, "zh"), "zh", "before the list has loaded");
  const store = memory();
  writeStudy(store, "pt");
  assert.equal(store.data[STUDY_KEY], "pt");
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readStudy(broken, catalogue, "es"), "es");
  assert.doesNotThrow(() => writeStudy(broken, "es"));
});

test("filters by kind and level", () => {
  const podcasts = itemsFor(catalogue, "zh", { kind: "podcast" });
  assert.ok(podcasts.length && podcasts.every((i) => i.kind === "podcast"));
  const easy = itemsFor(catalogue, "es", { level: "Beginner" });
  assert.ok(easy.length && easy.every((i) => i.level === "Beginner"));
  assert.deepEqual(itemsFor(catalogue, "nope"), []);
});

test("pictures and pages: YouTube's for a video, archive.org's for a recording", () => {
  const video = { youtube: "sHD_z90ZKV0" };
  const book = { audio: "https://archive.org/download/x_librivox/a_64kb.mp3", archive: "x_librivox" };
  assert.equal(thumbFor(video), "https://i.ytimg.com/vi/sHD_z90ZKV0/hqdefault.jpg");
  assert.equal(webPage(video), "https://www.youtube.com/watch?v=sHD_z90ZKV0");
  assert.equal(thumbFor(book), "https://archive.org/services/img/x_librivox");
  assert.equal(webPage(book), "https://archive.org/details/x_librivox");
});

test("Learn opens what's in the Library, downloads a recording, and needs the computer for YouTube", () => {
  const video = { youtube: "sHD_z90ZKV0" };
  const book = { audio: "https://archive.org/download/x/a.mp3" };
  assert.equal(learnPlan(video, { linked: true }), "import");
  assert.equal(learnPlan(video, { linked: false }), "web");
  assert.equal(learnPlan(book, { linked: false }), "download");
  assert.equal(learnPlan(book, { inLibrary: true }), "open");
});

test("finds an item's Library row: a video by its id, a recording by its title", () => {
  const video = { youtube: "sHD_z90ZKV0" };
  const book = { title: "聊齋志異 · 考城隍", audio: "https://archive.org/download/x/liaozhai_01.mp3" };
  assert.equal(fileName(book), "聊齋志異 · 考城隍.mp3");
  assert.equal(fileName({ title: 'A/B: "C"?', audio: "https://archive.org/download/x/y.mp3" }), "A B C.mp3");
  const sources = [
    { id: "1", url: "https://youtu.be/sHD_z90ZKV0?si=abc", status: "ready" },
    { id: "2", url: "", local: true, title: "聊齋志異 · 考城隍", status: "importing" },
    { id: "3", url: "https://www.youtube.com/watch?v=other123456" },
  ];
  assert.equal(sourceFor(video, sources)?.id, "1");
  assert.equal(sourceFor(book, sources)?.id, "2");
  assert.equal(sourceFor({ youtube: "zzzzzzzzzzz" }, sources), null);
});

test("a download reports its progress and keeps its type", async () => {
  const chunks = [new Uint8Array(30), new Uint8Array(70)];
  const fetchImpl = async () => ({
    ok: true,
    headers: new Headers({ "content-type": "audio/mpeg", "content-length": "100" }),
    body: { getReader: () => ({ read: async () => (chunks.length ? { done: false, value: chunks.shift() } : { done: true }) }) },
  });
  const seen = [];
  const blob = await download("https://archive.org/download/x/a.mp3", { fetchImpl, progress: (p) => seen.push(p) });
  assert.equal(blob.size, 100);
  assert.equal(blob.type, "audio/mpeg");
  assert.deepEqual(seen, [0.3, 1]);
  await assert.rejects(download("u", { fetchImpl: async () => ({ ok: false, status: 503 }) }), /503/);
});

test("a language's look: three colours, the third repeating the first for a two-colour flag", () => {
  const zh = themeVars("zh");
  assert.equal(zh["--study-1"], STUDY_THEMES.zh.colors[0]);
  assert.equal(zh["--study-ink"], zh["--study-1"]);
  assert.equal(themeVars("de")["--study-ink"], "#d1262c", "German black would vanish on the dark ground");
  assert.equal(zh["--study-3"], STUDY_THEMES.zh.colors[0]);
  assert.match(themeVars("fr")["--study-stripe"], /^linear-gradient\(90deg, #2350a8/);
  assert.deepEqual(themeVars("xx"), themeVars("zh"));
  assert.equal(minutesLabel(5), "5 min");
  assert.equal(minutesLabel(0), "1 min");
  assert.equal(minutesLabel(90), "1 h 30 min");
});
