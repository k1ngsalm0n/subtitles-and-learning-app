import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";

import { zipEntries, zipRead, ytdlpVersion, AAR, DEFAULT_ABIS } from "../scripts/fetch-android-ytdlp.mjs";
import { parseDevices, formatReport, reportPassed } from "../scripts/android-ytdlp-check.mjs";

// A minimal zip: one stored entry and one deflated, with a central directory.
function makeZip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text, deflate] of files) {
    const raw = Buffer.from(text);
    const data = deflate ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(deflate ? 8 : 0, 10);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

test("the AAR's files are read straight out of the zip, stored or deflated", () => {
  const zip = makeZip([["jni/x86_64/libqjs.so", "quickjs", false], ["jni/x86_64/libpython.so", "python".repeat(50), true]]);
  const entries = zipEntries(zip);
  assert.deepEqual([...entries.keys()], ["jni/x86_64/libqjs.so", "jni/x86_64/libpython.so"]);
  assert.equal(zipRead(zip, entries.get("jni/x86_64/libqjs.so")).toString(), "quickjs");
  assert.equal(zipRead(zip, entries.get("jni/x86_64/libpython.so")).toString(), "python".repeat(50));
  assert.throws(() => zipEntries(Buffer.from("not a zip at all, honestly")), /Not a zip/);
});

test("yt-dlp's version is read from inside its zipapp, after the #! line", () => {
  const zipapp = Buffer.concat([Buffer.from("#!/usr/bin/env python3\n"), makeZip([["yt_dlp/version.py", "__version__ = '2026.11.24.232653'\n", true]])]);
  // The offsets in a real zipapp count from the file's start; our test zip
  // counts from its own, which is how ytdlpVersion reads it (from the PK).
  assert.equal(ytdlpVersion(zipapp), "2026.11.24.232653");
});

test("the AAR is pinned by version and checksum, for phones and the emulator", () => {
  assert.match(AAR.url, new RegExp(`/${AAR.version}/library-${AAR.version}\\.aar$`));
  assert.match(AAR.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(DEFAULT_ABIS, ["arm64-v8a", "x86_64"]);
});

test("the check script finds devices that are ready, and reads the app's report", () => {
  assert.deepEqual(parseDevices("List of devices attached\nemulator-5554\tdevice\nR58M\tunauthorized\nabc\toffline\n\n"), ["emulator-5554"]);
  const good = {
    done: true,
    steps: [
      { name: "Python runs", status: "ok", detail: "3.12.11", ms: 400 },
      { name: "YouTube", status: "ok", detail: "read “Me at the zoo”, format 18", ms: 9000 },
    ],
    download: { file: "selftest.mp4", size: 629172, ms: 8000 },
  };
  assert.ok(reportPassed(good));
  assert.match(formatReport(good), /✔ Python runs\s+3\.12\.11 \(400 ms\)/);
  assert.match(formatReport(good), /✔ Download\s+selftest\.mp4, 614 KB/);
  const bad = { done: true, steps: [{ name: "YouTube", status: "failed", detail: "bot check" }, { name: "Next", status: "skipped" }] };
  assert.ok(!reportPassed(bad));
  assert.match(formatReport(bad), /✖ YouTube\s+bot check/);
  assert.match(formatReport(bad), /· Next/);
  assert.ok(!reportPassed({ done: true, steps: good.steps, download: { error: "no" } }));
});

test("the app may run what it carries: native libraries are unpacked on install", async () => {
  const manifest = await readFile(new URL("../android/AndroidManifest.xml", import.meta.url), "utf8");
  assert.match(manifest, /android:extractNativeLibs="true"/);
});
