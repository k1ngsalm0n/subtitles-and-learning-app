// Builds the phone edition: plain files that any static host serves (GitHub
// Pages does, .github/workflows/phone.yml). No server runs behind it — the
// page answers its own /api/… requests (public/js/phone/engine.mjs) and asks
// Groq directly, with the reader's own key.
//
//   node scripts/build-phone.mjs [--out dist/phone] [--dict data/cedict.u8]
//
// It is public/ copied as it is, plus two things:
//   * <html data-edition="phone">, which switches the engine on and hides
//     what needs a computer before the first paint (edition.mjs);
//   * data/strokes/<n>.json, Make Me a Hanzi's stroke order cut in 256
//     pieces by code point (n = code point % 256), so a phone fetches the
//     ~120 KB piece holding a character rather than the 30 MB file — when
//     data/graphics.txt is there (`npm run sync`). Arphic Public License;
//     see README.
//   * data/cedict.txt, CC-CEDICT for pinyin, word cuts, script conversion
//     and meanings — the full dictionary when `npm run sync` has fetched it
//     (data/cedict.u8), else the small seed. CC-CEDICT is CC BY-SA 4.0; its
//     own header, with the licence, is kept at the top of the file.

import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}

export const FULL_DICT = path.join(ROOT, "data", "cedict.u8");
export const SEED_DICT = path.join(ROOT, "data", "cedict-seed.u8");
export const STROKES = path.join(ROOT, "data", "graphics.txt");
export const STROKE_SHARDS = 256;
const STROKES_URL = "https://raw.githubusercontent.com/skishore/makemeahanzi/master/graphics.txt";

// Make Me a Hanzi's graphics.txt, downloaded now if this checkout hasn't got
// it: the Android app has no computer to ask for stroke order.
export async function fullStrokes() {
  if (!existsSync(STROKES)) {
    console.log("data/graphics.txt is missing: downloading stroke order (30 MB)…");
    const res = await fetch(STROKES_URL);
    if (!res.ok) throw new Error(`Stroke order download failed: HTTP ${res.status}`);
    await writeFile(`${STROKES}.download`, Buffer.from(await res.arrayBuffer()));
    const { rename } = await import("node:fs/promises");
    await rename(`${STROKES}.download`, STROKES);
  }
  return STROKES;
}

// graphics.txt (one JSON object per line) → { shard: { 你: { strokes, medians } } }.
export function strokeShards(text) {
  const shards = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const ch = entry.character;
    if (!ch) continue;
    const n = ch.codePointAt(0) % STROKE_SHARDS;
    if (!shards.has(n)) shards.set(n, {});
    shards.get(n)[ch] = { strokes: entry.strokes, medians: entry.medians };
  }
  return shards;
}

// The full CC-CEDICT, downloaded now if this checkout hasn't got it. An app
// built on the 66-entry seed cuts every line into single characters and
// leaves most of them without pinyin — it looks broken — and a worktree
// never has data/cedict.u8 (it's gitignored), which is how such an APK
// reached a phone. So the app's build fetches it rather than fall back.
export function fullDictionary() {
  if (!existsSync(FULL_DICT)) {
    console.log("data/cedict.u8 is missing: downloading the full CC-CEDICT…");
    execFileSync(process.execPath, [path.join(ROOT, "scripts", "fetch-cedict.mjs")], { stdio: "inherit" });
  }
  return FULL_DICT;
}

export async function buildPhone({ out = path.join(ROOT, "dist", "phone"), dict, strokes } = {}) {
  const dictionary =
    dict || [FULL_DICT, SEED_DICT].find((p) => existsSync(p));
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(path.join(ROOT, "public"), out, { recursive: true });

  const indexPath = path.join(out, "index.html");
  const html = await readFile(indexPath, "utf8");
  if (!/<html lang="en">/.test(html)) throw new Error("index.html's <html> tag isn't the one this build marks.");
  // phone.css after the page's own styles: the phone edition's look.
  if (!html.includes("</head>")) throw new Error("index.html has no </head> for phone.css.");
  await writeFile(
    indexPath,
    html
      .replace('<html lang="en">', '<html lang="en" data-edition="phone">')
      .replace("</head>", '  <link rel="stylesheet" href="phone.css" />\n  </head>'),
  );

  await mkdir(path.join(out, "data"), { recursive: true });
  await writeFile(path.join(out, "data", "cedict.txt"), await readFile(dictionary));
  const strokeFile = strokes ?? (existsSync(STROKES) ? STROKES : null);
  let strokeChars = 0;
  if (strokeFile) {
    await mkdir(path.join(out, "data", "strokes"), { recursive: true });
    for (const [n, chars] of strokeShards(await readFile(strokeFile, "utf8"))) {
      strokeChars += Object.keys(chars).length;
      await writeFile(path.join(out, "data", "strokes", `${n}.json`), JSON.stringify(chars));
    }
  }
  // GitHub Pages runs Jekyll otherwise, which skips some files.
  await writeFile(path.join(out, ".nojekyll"), "");
  const { size } = await stat(path.join(out, "data", "cedict.txt"));
  return { out, dictionary, dictionaryBytes: size, strokeChars };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await buildPhone({ out: arg("out", undefined) && path.resolve(arg("out")), dict: arg("dict", undefined) });
  console.log(`Phone edition in ${path.relative(process.cwd(), result.out) || "."}`);
  console.log(`Dictionary: ${path.relative(ROOT, result.dictionary)} (${(result.dictionaryBytes / 1e6).toFixed(1)} MB)`);
  console.log(result.strokeChars ? `Stroke order: ${result.strokeChars} characters` : "Stroke order: none (data/graphics.txt not downloaded)");
  if (result.dictionary === SEED_DICT) {
    console.log("Warning: that's the 66-entry seed. Most words will show as single characters with no pinyin;");
    console.log("run `node scripts/fetch-cedict.mjs` for the full dictionary before publishing this build.");
  }
}
