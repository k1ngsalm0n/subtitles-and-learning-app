// Checks yt-dlp on a real Android (a phone over USB, or the emulator), inside
// the app's own sandbox, where a shell test can't see what goes wrong: the
// native-library folder, Android's rule against running programs from app
// storage, Python's zip with its symlinks, QuickJS for YouTube, the network.
//
//   node scripts/android-ytdlp-check.mjs [--device emulator-5554] [--apk x.apk] [--keep] [--webview] [--url <link>]
//
// --url: the link the page downloads in the --webview check (default: the
// same 19-second video as the self-test), to try a real, full-length one.
//
// 1. Builds a debug APK as app.stele.check — another app beside the reader's
//    own Stele, never replacing it (or takes --apk).
// 2. Installs it and starts it with the self-test switch (MainActivity
//    .selfTest): every diagnosis step, then a real download of a 19-second
//    video, written to files/selftest.json, read here with run-as.
// 3. --webview: also drives the page itself over Chrome's remote debugging
//    (the DevTools protocol, by hand: Playwright can't attach to a WebView)
//    — the bridge, the events, the file handed to the page, and the checks
//    Settings runs — the path a pasted link takes.
// 4. Uninstalls it again, unless --keep.
//
// Exit status 0 only when every step passed.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CHECK_PACKAGE = "app.stele.check";

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}

export function findAdb(env = process.env) {
  const sdk = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, path.join(os.homedir(), "Android", "Sdk")].find((d) => d && existsSync(d));
  const adb = sdk && path.join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
  return adb && existsSync(adb) ? adb : "adb";
}

// "List of devices attached\nemulator-5554\tdevice\n" -> ["emulator-5554"]
export function parseDevices(text) {
  return String(text)
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state === "device")
    .map(([serial]) => serial);
}

// One line per step for the terminal: "✔ Python runs  3.12.11 OpenSSL … (120 ms)".
export function formatReport(report) {
  const mark = { ok: "✔", failed: "✖", skipped: "·" };
  const lines = (report.steps || []).map(
    (s) => `${mark[s.status] || "?"} ${s.name.padEnd(16)} ${s.detail || s.status}${s.ms != null ? ` (${s.ms} ms)` : ""}`,
  );
  if (report.download) {
    lines.push(
      report.download.error
        ? `✖ Download         ${report.download.error}`
        : `✔ Download         ${report.download.file}, ${(report.download.size / 1024).toFixed(0)} KB in ${report.download.ms} ms`,
    );
  }
  if (report.error) lines.push(`✖ ${report.error}`);
  return lines.join("\n");
}

export function reportPassed(report) {
  const steps = report.steps || [];
  return steps.length > 0 && steps.every((s) => s.status === "ok") && Boolean(report.download?.file) && !report.error;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const adbBin = findAdb();
  const devices = parseDevices(execFileSync(adbBin, ["devices"]).toString());
  const device = arg("device", devices[0]);
  if (!device) throw new Error("No Android device or emulator connected (adb devices is empty).");
  const adb = (...args) => execFileSync(adbBin, ["-s", device, ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  // A fresh emulator says it has booted a while before it can install
  // anything ("Can't find service: package"); wait for the package manager.
  for (let tries = 0; ; tries++) {
    try {
      if (adb("shell", "pm", "path", "android").includes("package:")) break;
    } catch {
      // Not yet.
    }
    if (tries > 60) throw new Error(`${device} never became ready to install apps.`);
    await sleep(2000);
  }
  const abi = adb("shell", "getprop", "ro.product.cpu.abi").trim();
  console.log(`Device ${device} (${abi})`);

  let apk = arg("apk", "");
  if (!apk) {
    const { buildAndroid } = await import("./build-android.mjs");
    apk = path.join(os.tmpdir(), "stele-ytdlp-check.apk");
    console.log("Building a debug APK as app.stele.check…");
    await buildAndroid({ out: apk, debug: true, packageName: CHECK_PACKAGE, abis: [abi], dict: arg("dict", undefined) });
  }
  console.log("Installing…");
  adb("install", "-r", "-t", apk);
  let passed = false;
  try {
    try {
      adb("shell", "run-as", CHECK_PACKAGE, "rm", "-f", "files/selftest.json");
    } catch {
      // A fresh install has no data folder until it first runs.
    }
    adb("shell", "am", "force-stop", CHECK_PACKAGE);
    adb("shell", "am", "start", "-W", "-n", `${CHECK_PACKAGE}/app.stele.MainActivity`, "--ez", "stele.selftest", "true");
    let report = {};
    let shown = 0;
    const deadline = Date.now() + 5 * 60_000;
    while (Date.now() < deadline) {
      await sleep(1500);
      try {
        report = JSON.parse(adb("shell", "run-as", CHECK_PACKAGE, "cat", "files/selftest.json"));
      } catch {
        continue;
      }
      const lines = formatReport(report).split("\n").filter(Boolean);
      for (const line of lines.slice(shown)) console.log(line);
      shown = lines.length;
      if (report.done) break;
    }
    if (!report.done) console.log("✖ The self-test didn't finish in five minutes.");
    passed = reportPassed(report);
    if (passed && process.argv.includes("--webview")) passed = await webviewCheck(adb, CHECK_PACKAGE);
  } finally {
    if (!process.argv.includes("--keep")) {
      try {
        adb("uninstall", CHECK_PACKAGE);
      } catch {
        // Already gone.
      }
    }
  }
  console.log(passed ? "\nyt-dlp works on this device." : "\nyt-dlp does NOT work on this device yet — see above.");
  process.exit(passed ? 0 : 1);
}

// The page's own path, driven over Chrome's remote debugging: the bridge
// downloads, the events reach the page, and the page reads the file.
async function webviewCheck(adb, package_) {
  adb("shell", "am", "force-stop", package_);
  adb("shell", "am", "start", "-W", "-n", `${package_}/app.stele.MainActivity`);
  let pid = "";
  for (let i = 0; i < 30 && !pid; i++) {
    pid = adb("shell", "pidof", package_).trim();
    if (!pid) await sleep(1000);
  }
  const socketName = `webview_devtools_remote_${pid}`;
  for (let i = 0; i < 30 && !adb("shell", "cat", "/proc/net/unix").includes(socketName); i++) await sleep(1000);
  const port = 9300 + Math.floor(Math.random() * 600);
  adb("forward", `tcp:${port}`, `localabstract:${socketName}`);
  let ok = true;
  const say = (good, label, detail) => {
    console.log(`${good ? "✔" : "✖"} ${label.padEnd(16)} ${detail}`);
    ok &&= good;
  };
  try {
    let target;
    for (let i = 0; i < 30 && !target; i++) {
      const pages = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => []);
      target = pages.find((p) => p.type === "page" && p.url.includes("appassets"));
      if (!target) await sleep(1000);
    }
    if (!target) throw new Error("No Stele page in the WebView.");
    const page = await devtools(target.webSocketDebuggerUrl);
    try {
      await page.until("document.querySelector('#transcript .line') !== null", 30_000);
      const info = await page.evaluate("import('/js/backend.mjs').then(m => m.api('/api/ytdlp')).then(r => r.json())");
      say(Boolean(info.available), "The page", `sees yt-dlp ${info.version || "—"} (${info.abi || "?"})`);
      const got = await page.evaluate(`(async () => {
        const { nativeYtdlp } = await import('/js/phone/native.mjs');
        let events = 0;
        const t = Date.now();
        const r = await nativeYtdlp().download(${JSON.stringify(TEST_URL)}, { onProgress: () => events++ });
        const head = new Uint8Array(await r.blob.slice(4, 8).arrayBuffer());
        return { title: r.title, size: r.blob.size, type: r.blob.type, box: String.fromCharCode(...head), events, ms: Date.now() - t };
      })()`, 300_000);
      say(got.size > 100_000 && got.box === "ftyp" && got.events > 0, "Download (page)", `“${got.title}”, ${Math.round(got.size / 1024)} KB ${got.type}, MP4 header ${JSON.stringify(got.box)}, ${got.events} progress events, ${got.ms} ms`);
      const gone = await page.evaluate("fetch('/__ytdlp/abcdef.mp4').then(r => r.status)");
      say(gone === 404, "Handed over once", `the file is gone after the page kept it (${gone})`);
      const checks = await page.evaluate(`import('/js/backend.mjs').then(m => m.api('/api/ytdlp', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'diagnose' }) })).then(r => r.json())`, 300_000);
      const steps = checks.steps || [];
      const update = await page.evaluate(`import('/js/backend.mjs').then(m => m.api('/api/ytdlp', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'update' }) })).then(r => r.json())`, 300_000);
      say(!update.error && Boolean(update.after), "Update yt-dlp", update.error || (update.updated ? `${update.before} → ${update.after}` : `${update.after} is the newest (downloaded, ran, kept the old one)`));
      say(steps.length > 0 && steps.every((s) => s.status === "ok"), "Settings checks", steps.map((s) => `${s.name} ${s.status}`).join(", ") || checks.error);
    } finally {
      page.close();
    }
  } catch (error) {
    say(false, "WebView", error.message);
  } finally {
    try {
      adb("forward", "--remove", `tcp:${port}`);
    } catch {
      // Gone with the app.
    }
  }
  return ok;
}

const TEST_URL = arg("url", "https://www.youtube.com/watch?v=jNQXAC9IVRw");

// A tiny DevTools-protocol client: Runtime.evaluate, awaiting promises.
function devtools(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let next = 0;
    const waiting = new Map();
    ws.onerror = () => reject(new Error("Couldn't attach to the WebView."));
    ws.onmessage = (msg) => {
      const reply = JSON.parse(msg.data);
      const pending = waiting.get(reply.id);
      if (!pending) return;
      waiting.delete(reply.id);
      if (reply.error) pending.reject(new Error(reply.error.message));
      else if (reply.result?.exceptionDetails) {
        const d = reply.result.exceptionDetails;
        pending.reject(new Error(d.exception?.description || d.text));
      } else pending.resolve(reply.result?.result?.value);
    };
    ws.onopen = () => {
      const evaluate = (expression, timeout = 60_000) =>
        new Promise((res, rej) => {
          const id = ++next;
          const timer = setTimeout(() => {
            waiting.delete(id);
            rej(new Error(`The page didn't answer in ${timeout / 1000}s.`));
          }, timeout);
          waiting.set(id, { resolve: (v) => (clearTimeout(timer), res(v)), reject: (e) => (clearTimeout(timer), rej(e)) });
          ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
        });
      resolve({
        evaluate,
        async until(expression, timeout) {
          const end = Date.now() + timeout;
          while (Date.now() < end) {
            if (await evaluate(`Boolean(${expression})`).catch(() => false)) return;
            await sleep(500);
          }
          throw new Error(`The page never got ready (${expression}).`);
        },
        close: () => ws.close(),
      });
    };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
