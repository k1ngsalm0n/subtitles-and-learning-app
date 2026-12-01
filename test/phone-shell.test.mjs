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
