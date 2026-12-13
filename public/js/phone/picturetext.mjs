// A picture's translation, laid over the picture where each line was read
// from, in place of the transcript under it. A switch at the bottom shows
// the picture as it is (Original) or translated (Translation); a tap on one
// translated line shows that line's own words in its place for a moment.
//
// The boxes are the vision model's estimates (groq.mjs `pictureBox`), as
// fractions of the picture. Each block is painted in the colour behind the
// text it covers and written in the text's own colour, so a translated menu
// still looks like the menu.

import { drawnArea } from "../imagehighlight.mjs";

// The background behind a line and the colour of its letters, from the
// picture's pixels (RGBA, `width` × `height`) and the line's box. The edge
// of the box is mostly background; of the pixels inside, the ones furthest
// from it are the letters. Too little contrast between the two and the
// letters are black or white, whichever reads.
export function blockColours(pixels, width, height, box) {
  const [bx, by, bw, bh] = box;
  const x0 = clamp(Math.floor(bx * width), 0, width - 1);
  const y0 = clamp(Math.floor(by * height), 0, height - 1);
  const x1 = clamp(Math.ceil((bx + bw) * width) - 1, x0, width - 1);
  const y1 = clamp(Math.ceil((by + bh) * height) - 1, y0, height - 1);
  const at = (x, y) => {
    const i = (y * width + x) * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const edge = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 40));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 12));
  for (let x = x0; x <= x1; x += stepX) edge.push(at(x, y0), at(x, y1));
  for (let y = y0; y <= y1; y += stepY) edge.push(at(x0, y), at(x1, y));
  const bg = [0, 1, 2].map((c) => median(edge.map((p) => p[c])));
  const inside = [];
  for (let y = y0; y <= y1; y += stepY) for (let x = x0; x <= x1; x += stepX) inside.push(at(x, y));
  inside.sort((a, b) => distance(b, bg) - distance(a, bg));
  const ink = inside.slice(0, Math.max(1, Math.ceil(inside.length / 10)));
  let fg = [0, 1, 2].map((c) => Math.round(ink.reduce((sum, p) => sum + p[c], 0) / ink.length));
  if (contrast(fg, bg) < 3) fg = luminance(bg) > 0.4 ? [17, 17, 17] : [255, 255, 255];
  return { bg: rgb(bg), fg: rgb(fg) };
}

// The lines that can be drawn: read from the content (not the clock or the
// buttons around it), with a box, and translated, unless showing originals.
export function drawable(lines, show = "translation") {
  return (lines || [])
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line?.box && !line.chrome && (show === "original" ? line.text : line.translation));
}

export function setupPictureText(doc, root, { state, image, display = (line) => line.translation || "", original = (line) => line.text }) {
  const layer = el(doc, "div", { id: "phonePictureText", class: "phone-picture-text" });
  const switcher = el(doc, "div", { id: "phonePictureShow", class: "phone-picture-show", role: "group", "aria-label": "Show the picture" });
  const buttons = {};
  for (const [id, label] of [["original", "Original"], ["translation", "Translation"]]) {
    buttons[id] = el(doc, "button", { type: "button", "data-show": id, "aria-pressed": "false" }, label);
    switcher.append(buttons[id]);
  }
  let show = "translation";
  let pixels = null;
  let pixelsFor = "";

  function readPixels() {
    const src = image?.getAttribute("src") || "";
    if (pixelsFor === src) return pixels;
    if (!image?.naturalWidth) return null;
    pixelsFor = src;
    pixels = null;
    try {
      const scale = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = doc.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0, width, height);
      pixels = { data: context.getImageData(0, 0, width, height).data, width, height };
    } catch {
      pixels = null;
    }
    return pixels;
  }

  // On when a picture is open and its reader gave boxes; then the picture
  // has the screen and the transcript isn't needed.
  function sync() {
    const picture = root.dataset.phoneMedia === "picture" && image?.getAttribute("src");
    const lines = state.subtitles || [];
    const boxed = Boolean(picture) && lines.some((line) => line?.box && !line.chrome);
    if (boxed) root.dataset.phonePicture = show;
    else delete root.dataset.phonePicture;
    for (const [id, button] of Object.entries(buttons)) button.setAttribute("aria-pressed", String(id === show));
    paint(boxed);
  }

  function paint(on = root.dataset.phonePicture) {
    layer.replaceChildren();
    if (!on || show === "original" || !image?.naturalWidth) return;
    const frame = image.getBoundingClientRect();
    const host = layer.offsetParent?.getBoundingClientRect?.() || { left: 0, top: 0 };
    const area = drawnArea(image.naturalWidth, image.naturalHeight, image.clientWidth, image.clientHeight);
    if (!area) return;
    const left0 = frame.left - host.left + area.left;
    const top0 = frame.top - host.top + area.top;
    const colours = readPixels();
    for (const { line, index } of drawable(state.subtitles, show)) {
      // A little past the model's box: its estimate can stop short of the
      // letters, and a sliver of them showing round a block looks broken.
      const box = grow(line.box);
      const [x, y, w, h] = box;
      // Not a <button>: the phone's button look would paint over the colours.
      const block = el(doc, "div", { class: "phone-picture-line", role: "button", tabindex: "0", "data-index": String(index) });
      const text = display(line);
      block.textContent = text;
      block.dataset.translation = text;
      block.dataset.original = original(line);
      Object.assign(block.style, {
        left: `${left0 + x * area.width}px`,
        top: `${top0 + y * area.height}px`,
        width: `${Math.max(24, w * area.width)}px`,
        minHeight: `${Math.max(12, h * area.height)}px`,
      });
      if (colours) {
        const { bg, fg } = blockColours(colours.data, colours.width, colours.height, box);
        block.style.setProperty("--block-bg", bg);
        block.style.setProperty("--block-fg", fg);
      }
      layer.append(block);
      fit(block, Math.max(12, h * area.height));
    }
  }

  // The biggest type that fits the line's box, never under 10px; a long
  // translation in a small box grows the box downwards instead.
  function fit(block, height) {
    let lo = 10;
    let hi = Math.max(10, Math.min(40, height * 0.82));
    block.style.fontSize = `${hi}px`;
    if (fits(block, height)) return;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      block.style.fontSize = `${mid}px`;
      if (fits(block, height)) lo = mid;
      else hi = mid;
    }
    block.style.fontSize = `${Math.floor(lo * 10) / 10}px`;
  }
  const fits = (block, height) => block.scrollHeight <= height + 1 && block.scrollWidth <= block.clientWidth + 1;

  switcher.addEventListener("click", (event) => {
    const id = event.target.closest("button")?.dataset.show;
    if (!id || id === show) return;
    show = id;
    sync();
  });
  // One line's own words, in its place, until tapped again.
  layer.addEventListener("click", (event) => {
    const block = event.target.closest(".phone-picture-line");
    if (!block) return;
    const original = block.classList.toggle("showing-original");
    block.textContent = original ? block.dataset.original : block.dataset.translation;
    const height = parseFloat(block.style.minHeight) || 12;
    fit(block, height);
  });
  image?.addEventListener("load", () => sync());
  addEventListener("resize", () => paint());

  return { layer, switcher, sync, get show() { return show; } };
}

function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(child);
  return node;
}
export function grow([x, y, w, h], by = 0.18) {
  const pad = Math.min(h * by, 0.02);
  const x0 = Math.max(0, x - pad);
  const y0 = Math.max(0, y - pad);
  return [x0, y0, Math.min(1, x + w + pad) - x0, Math.min(1, y + h + pad) - y0];
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function luminance([r, g, b]) {
  const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const rgb = ([r, g, b]) => `rgb(${r}, ${g}, ${b})`;
