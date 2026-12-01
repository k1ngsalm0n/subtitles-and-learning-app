// yt-dlp on the phone itself (the Android app only: MainActivity.java and
// YtDlp.java), so a pasted link imports with no computer.
//
// The app's bridge, window.SteleAndroid, starts a job and answers through
// window.steleYtdlpEvent(job, event) as it goes; the downloaded file is then
// read from /__ytdlp/<file>, the app's own address. This module turns that
// into promises the engine (engine.mjs) can wait on. In a browser there is
// no bridge, nativeYtdlp() is null, and links go to a linked computer.

const listeners = new Map();

function dispatch(job, event) {
  listeners.get(job)?.(event);
}

let jobs = 0;
const newJob = () => `j${Date.now().toString(36)}${(jobs++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// -> { info, download, diagnose, update } | null
export function nativeYtdlp(scope = globalThis) {
  const bridge = scope.SteleAndroid;
  if (!bridge || typeof bridge.ytdlpInfo !== "function") return null;
  let info;
  try {
    info = JSON.parse(bridge.ytdlpInfo());
  } catch {
    return null;
  }
  if (!info?.available) return null;
  scope.steleYtdlpEvent = dispatch;

  // Starts `start(job)` and resolves on its "done" event, rejects on "error";
  // every other event goes to `onEvent`.
  const run = (start, onEvent = () => {}) =>
    new Promise((resolve, reject) => {
      const job = newJob();
      listeners.set(job, (event) => {
        if (event?.type === "done") {
          listeners.delete(job);
          resolve({ job, ...event });
        } else if (event?.type === "error") {
          listeners.delete(job);
          reject(new Error(event.error || "yt-dlp failed."));
        } else {
          onEvent(event);
        }
      });
      try {
        start(job);
      } catch (error) {
        listeners.delete(job);
        reject(error);
      }
    });

  return {
    info: () => JSON.parse(bridge.ytdlpInfo()),

    // -> { blob, title, duration, file } — the file is read and then
    // forgotten by the app, so it lives only in the page from here on.
    async download(url, { onProgress = () => {}, fetchImpl = (...a) => scope.fetch(...a) } = {}) {
      const done = await run(
        (job) => bridge.ytdlpDownload(job, url),
        (event) => {
          if (event.type === "progress") onProgress(Number(event.done) || 0, Number(event.total) || 0);
        },
      );
      try {
        const res = await fetchImpl(`/__ytdlp/${encodeURIComponent(done.file)}`);
        if (!res.ok) throw new Error("The phone downloaded the video but couldn't hand it over.");
        const blob = await res.blob();
        return { blob, title: done.title || "", duration: done.duration || 0, file: done.file };
      } finally {
        bridge.ytdlpForget(done.job);
      }
    },

    // -> [{ name, status: "ok"|"failed"|"skipped", detail, ms }]
    async diagnose(onStep = () => {}) {
      const done = await run(
        (job) => bridge.ytdlpDiagnose(job),
        (event) => event.type === "step" && onStep(event.step),
      );
      return done.steps || [];
    },

    // -> { before, after, updated }
    update: () => run((job) => bridge.ytdlpUpdate(job)),
  };
}
