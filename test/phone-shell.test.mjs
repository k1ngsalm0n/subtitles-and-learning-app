import test from "node:test";
import assert from "node:assert/strict";

import { SPEEDS, stepSpeed } from "../public/js/phone/shell.mjs";
import { createThumbs, youtubeId } from "../public/js/phone/thumbs.mjs";

test("Slow and Fast move the speed half a step, from 0.5× to 2×", () => {
  assert.deepEqual(SPEEDS, [0.5, 1, 1.5, 2]);
  assert.equal(stepSpeed(1, -1), 0.5);
  assert.equal(stepSpeed(0.5, -1), 0.5, "no slower than half");
  assert.equal(stepSpeed(1, 1), 1.5);
  assert.equal(stepSpeed(1.5, 1), 2);
  assert.equal(stepSpeed(2, 1), 2, "no faster than double");
  assert.equal(stepSpeed(2, -1), 1.5);
  assert.equal(stepSpeed(0.7, 1), 1.5, "a speed set elsewhere counts as normal");
});

test("a picture for each video: a frame of its own file, else YouTube's, asked once", async () => {
  const asked = [];
  const thumbs = createThumbs({
    fetchEntry: async (id) => (asked.push(id), { videoUrl: id === "a".repeat(32) ? "blob:x" : "" }),
    frame: async (src) => `data:image/jpeg;frame-of-${src}`,
  });
  const own = { libraryId: "a".repeat(32), url: "" };
  assert.equal(await thumbs.thumbFor(own), "data:image/jpeg;frame-of-blob:x");
  assert.equal(await thumbs.thumbFor(own), "data:image/jpeg;frame-of-blob:x");
  assert.equal(thumbs.cached(own.libraryId), "data:image/jpeg;frame-of-blob:x");
  const linked = { libraryId: "b".repeat(32), url: "https://youtu.be/dQw4w9WgXcQ?si=x" };
  assert.equal(await thumbs.thumbFor(linked), "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  assert.equal(await thumbs.thumbFor({ libraryId: "c".repeat(32), url: "" }), "");
  assert.deepEqual(asked, ["a".repeat(32), "b".repeat(32), "c".repeat(32)]);
});

test("YouTube ids from every kind of link", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://m.youtube.com/live/dQw4w9WgXcQ?x=1",
  ]) {
    assert.equal(youtubeId(url), "dQw4w9WgXcQ", url);
  }
  assert.equal(youtubeId("https://vimeo.com/123"), "");
});

import { strokeShards } from "../scripts/build-phone.mjs";
import { createEngine } from "../public/js/phone/engine.mjs";
import { memoryStore } from "../public/js/phone/store.mjs";

test("stroke order on the phone: cut into pieces by code point, answered as the server does", async () => {
  const line = (ch, n) => JSON.stringify({ character: ch, strokes: Array(n).fill("M 0 0 Z"), medians: Array(n).fill([[0, 0]]) });
  const shards = strokeShards([line("今", 4), line("天", 4), "not json", ""].join("\n"));
  assert.deepEqual([...shards.keys()].sort((a, b) => a - b), ["今".codePointAt(0) % 256, "天".codePointAt(0) % 256].sort((a, b) => a - b));
  const asked = [];
  const engine = createEngine({
    store: memoryStore(),
    settings: { get: () => null, set() {} },
    loadStrokeShard: async (n) => (asked.push(n), shards.get(n) || {}),
  });
  const got = await (await engine("/api/strokes?chars=" + encodeURIComponent("今天今a好"))).json();
  assert.deepEqual(Object.keys(got).sort(), ["今", "天"].sort());
  assert.equal(got["今"].strokes.length, 4);
  assert.ok(Array.isArray(got["天"].medians));
  await engine("/api/strokes?chars=" + encodeURIComponent("今"));
  assert.equal(asked.filter((n) => n === "今".codePointAt(0) % 256).length, 1, "a piece is fetched once");
});
