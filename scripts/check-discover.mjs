// Checks the phone's Home catalogue (public/data/discover.json) against the
// sites it points at: every YouTube video still there (YouTube's oEmbed answers
// for it), every LibriVox recording still served by archive.org as audio with
// CORS open, so a phone can download it itself.
//
//   node scripts/check-discover.mjs [--names]
//
// --names prints the channel each video is from, to check the "by" fields.
// Exits 1 when anything is gone. Needs the network; not part of `npm test`.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalogue = JSON.parse(await readFile(path.join(ROOT, "public", "data", "discover.json"), "utf8"));
const names = process.argv.includes("--names");

async function checkVideo(item) {
  const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${item.youtube}`)}`;
  const res = await fetch(url);
  // 401: the uploader turned embedding off. The video is there (yt-dlp
  // imports it all the same); oEmbed just won't describe it.
  if (res.status === 401) return names ? (console.log(`  ${item.youtube}  (embedding off) — ${item.title}`), "") : "";
  if (!res.ok) return `HTTP ${res.status} from YouTube: gone or private`;
  const info = await res.json();
  if (names) console.log(`  ${item.youtube}  ${info.author_name}  — ${info.title}`);
  return "";
}

async function checkAudio(item) {
  // A range of one byte: enough to see the type and the CORS header.
  const res = await fetch(item.audio, { headers: { Origin: "https://example.github.io", Range: "bytes=0-0" }, redirect: "follow" });
  if (!res.ok) return `HTTP ${res.status}`;
  if (!/^audio\//.test(res.headers.get("content-type") || "")) return `served as ${res.headers.get("content-type")}`;
  if (res.headers.get("access-control-allow-origin") !== "*") return "no CORS: a phone couldn't download it";
  await res.body?.cancel();
  return "";
}

let bad = 0;
const jobs = [];
for (const [lang, items] of Object.entries(catalogue.languages)) {
  for (const item of items) {
    const check = item.youtube ? checkVideo(item) : checkAudio(item);
    jobs.push(
      check
        .catch((error) => error.message)
        .then((problem) => {
          if (!problem) return;
          bad += 1;
          console.log(`✗ ${lang} ${item.kind} “${item.title}”: ${problem}`);
        }),
    );
  }
}
await Promise.all(jobs);
console.log(bad ? `${bad} of ${jobs.length} items need replacing.` : `All ${jobs.length} items are there.`);
process.exit(bad ? 1 : 0);
