// Fetches what the Android app needs to run yt-dlp on the phone itself, so a
// pasted link imports with no computer (android/src/app/stele/YtDlp.java):
//
//   * Python for Android and QuickJS (yt-dlp's JavaScript runtime for
//     YouTube, in place of deno), from youtubedl-android's library AAR on
//     Maven Central — pinned and checked against a SHA-256 written here.
//     Per ABI: libpython.so (the interpreter, run as a program),
//     libpython.zip.so (the Python install, unpacked on first run) and
//     libqjs.so. Named lib*.so because Android only lets an app run
//     programs from its native-library folder.
//   * yt-dlp itself, the newest nightly (a zipapp Python runs). Not pinned:
//     YouTube breaks old copies within weeks, and the app updates it anyway.
//
// Into data/android-ytdlp/ (gitignored, like the dictionary). Cached: run
// again with --fresh to fetch everything anew.
//
//   node scripts/fetch-android-ytdlp.mjs [--abis arm64-v8a,x86_64] [--fresh]
//
// youtubedl-android is GPL-3.0, Python PSF, QuickJS MIT, yt-dlp Unlicense;
// Stele is AGPL-3.0, which may include all of them.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const OUT = path.join(ROOT, "data", "android-ytdlp");

export const AAR = {
  version: "0.18.1",
  url: "https://repo1.maven.org/maven2/io/github/junkfood02/youtubedl-android/library/0.18.1/library-0.18.1.aar",
  sha256: "579b5fb480892b1abc2b218c2089699d52759cc8d7ba256bf876453f0365faef",
};
export const YTDLP_URL = "https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp";
// arm64-v8a: every phone of the last several years. x86_64: the emulator.
// armeabi-v7a (old 32-bit phones) and x86 are in the AAR too, at ~15 MB each.
export const DEFAULT_ABIS = ["arm64-v8a", "x86_64"];
export const ALL_ABIS = ["arm64-v8a", "armeabi-v7a", "x86", "x86_64"];
export const NATIVE_FILES = ["libpython.so", "libpython.zip.so", "libqjs.so"];

// The entries of a zip, read from its central directory: name -> { method,
// compressedSize, offset }. Enough for the AAR (stored and deflated only).
export function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file.");
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("Damaged zip directory.");
    const method = buf.readUInt16LE(at + 10);
    const compressedSize = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const offset = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    entries.set(name, { method, compressedSize, offset });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function zipRead(buf, entry) {
  const local = entry.offset;
  if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("Damaged zip entry.");
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`Unsupported zip method ${entry.method}.`);
}

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

async function download(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// "2026.11.24.232653" from the zipapp's yt_dlp/version.py.
export function ytdlpVersion(zipapp) {
  const start = zipapp.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const zip = start > 0 ? zipapp.subarray(start) : zipapp;
  const entries = zipEntries(zip);
  const entry = entries.get("yt_dlp/version.py");
  if (!entry) throw new Error("That yt-dlp has no version.py.");
  const m = /__version__\s*=\s*['"]([^'"]+)/.exec(zipRead(zip, entry).toString("utf8"));
  if (!m) throw new Error("Couldn't read yt-dlp's version.");
  return m[1];
}

export async function fetchAndroidYtdlp({ abis = DEFAULT_ABIS, fresh = false, out = OUT, log = console.log } = {}) {
  const unknown = abis.filter((abi) => !ALL_ABIS.includes(abi));
  if (unknown.length) throw new Error(`Unknown ABI: ${unknown.join(", ")} (one of ${ALL_ABIS.join(", ")})`);
  await mkdir(out, { recursive: true });
  const stamp = path.join(out, "aar-version");
  const have = existsSync(stamp) ? (await readFile(stamp, "utf8")).trim() : "";
  const missing = abis.some((abi) => NATIVE_FILES.some((f) => !existsSync(path.join(out, "lib", abi, f))));
  if (fresh || missing || have !== AAR.version) {
    log(`Fetching Python and QuickJS for Android (youtubedl-android ${AAR.version})…`);
    const aar = await download(AAR.url);
    const sum = sha256(aar);
    if (sum !== AAR.sha256) throw new Error(`youtubedl-android's AAR doesn't match its pinned checksum (got ${sum}).`);
    const entries = zipEntries(aar);
    for (const abi of abis) {
      await mkdir(path.join(out, "lib", abi), { recursive: true });
      for (const file of NATIVE_FILES) {
        const entry = entries.get(`jni/${abi}/${file}`);
        if (!entry) throw new Error(`The AAR has no jni/${abi}/${file}.`);
        await writeFile(path.join(out, "lib", abi, file), zipRead(aar, entry));
      }
    }
    await writeFile(stamp, AAR.version + "\n");
  }
  const ytdlpFile = path.join(out, "yt-dlp");
  if (fresh || !existsSync(ytdlpFile)) {
    log("Fetching the newest yt-dlp…");
    const zipapp = await download(YTDLP_URL);
    if (zipapp.subarray(0, 2).toString() !== "#!") throw new Error("That download isn't yt-dlp's zipapp.");
    const version = ytdlpVersion(zipapp);
    const temp = `${ytdlpFile}.tmp`;
    await writeFile(temp, zipapp);
    await rename(temp, ytdlpFile);
    await writeFile(path.join(out, "yt-dlp.version"), version + "\n");
  }
  const version = (await readFile(path.join(out, "yt-dlp.version"), "utf8")).trim();
  return { dir: out, abis, ytdlpVersion: version, aarVersion: AAR.version };
}

export async function removeAndroidYtdlp(out = OUT) {
  await rm(out, { recursive: true, force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--abis");
  const abis = at > 0 ? process.argv[at + 1].split(",").map((s) => s.trim()).filter(Boolean) : DEFAULT_ABIS;
  const result = await fetchAndroidYtdlp({ abis, fresh: process.argv.includes("--fresh") });
  console.log(`Ready in ${path.relative(process.cwd(), result.dir)}: yt-dlp ${result.ytdlpVersion}, ${result.abis.join(" + ")}`);
}
