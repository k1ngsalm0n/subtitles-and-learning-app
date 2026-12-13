import test from "node:test";
import assert from "node:assert/strict";
import { pictureBox } from "../public/js/phone/groq.mjs";
import { blockColours, drawable, grow } from "../public/js/phone/picturetext.mjs";

test("a line's box from the model becomes fractions of the picture", () => {
  // Qwen's own 0–1000 grid, x1 y1 x2 y2.
  assert.deepEqual(pictureBox([100, 200, 600, 260]), [0.1, 0.2, 0.5, 0.06]);
  // Already fractions.
  assert.deepEqual(pictureBox([0.1, 0.2, 0.6, 0.26]), [0.1, 0.2, 0.5, 0.06]);
  // Pixels of the picture that was sent (only tellable past 1000).
  assert.deepEqual(pictureBox([160, 300, 1200, 390], { width: 1600, height: 1500 }), [0.1, 0.2, 0.65, 0.06]);
  // Corners given the wrong way round, or running off the edge.
  assert.deepEqual(pictureBox([600, 260, 100, 200]), [0.1, 0.2, 0.5, 0.06]);
  assert.deepEqual(pictureBox([900, 0, 1200, 50]), [0.9, 0, 0.1, 0.05]);
  // Not a box.
  for (const bad of [null, "box", [1, 2, 3], [1, 2, "x", 4], [500, 500, 500, 700], [NaN, 1, 2, 3]]) assert.equal(pictureBox(bad), null);
});

function picture(width, height, bg, ink, inked) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = inked(x, y) ? ink : bg;
      data.set([...c, 255], (y * width + x) * 4);
    }
  return data;
}

test("a block takes the colour behind the line and the colour of its letters", () => {
  // Dark red letters on a pale yellow sign.
  const data = picture(100, 50, [250, 240, 200], [150, 20, 20], (x, y) => y > 15 && y < 35 && x % 4 < 2 && x > 10 && x < 90);
  assert.deepEqual(blockColours(data, 100, 50, [0.05, 0.2, 0.9, 0.6]), { bg: "rgb(250, 240, 200)", fg: "rgb(150, 20, 20)" });
  // Letters too close to the background to read: black on light, white on dark.
  const faint = picture(40, 20, [200, 200, 200], [190, 190, 190], (x) => x % 2 === 0);
  assert.equal(blockColours(faint, 40, 20, [0, 0, 1, 1]).fg, "rgb(17, 17, 17)");
  const dark = picture(40, 20, [20, 20, 30], [30, 30, 40], (x) => x % 2 === 0);
  assert.equal(blockColours(dark, 40, 20, [0, 0, 1, 1]).fg, "rgb(255, 255, 255)");
});

test("only content lines with a box, and a translation, are drawn", () => {
  const lines = [
    { text: "9:41", chrome: true, box: [0, 0, 0.1, 0.05], translation: "9:41" },
    { text: "菜單", box: [0.1, 0.1, 0.5, 0.1], translation: "Menu" },
    { text: "牛肉麵", box: null, translation: "Beef noodles" },
    { text: "小籠包", box: [0.1, 0.3, 0.5, 0.1] },
  ];
  assert.deepEqual(drawable(lines).map((d) => d.index), [1]);
  assert.deepEqual(drawable(lines, "original").map((d) => d.index), [1, 3]);
});

test("a block reaches a little past the model's box, never off the picture", () => {
  const [x, y, w, h] = grow([0.1, 0.2, 0.5, 0.05]);
  assert.ok(x < 0.1 && y < 0.2 && x + w > 0.6 && y + h > 0.25);
  assert.deepEqual(grow([0, 0, 1, 1]), [0, 0, 1, 1]);
});
