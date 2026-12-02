// A picture for each video on Home: a frame from the video itself, taken
// once on this phone and kept (IndexedDB, "stele-thumbs"), so Home has
// pictures with no connection. A video whose file isn't on the phone (a
// link the computer imported, opened before it was copied) falls back to
// YouTube's own picture when the link is a YouTube one.
//
// Frames are taken one at a time, from a hidden <video> fed the file the
// player would use (/api/library/<id> answers with its blob: address).

import { api } from "../backend.mjs";

const DB = "stele-thumbs";
const STORE = "thumbs";
const WIDTH = 480;

let dbReady = null;
function db() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  dbReady ??= new Promise((resolve) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => resolve(null);
  });
  return dbReady;
}
async function idb(mode, fn) {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => resolve(null);
  });
}

export function youtubeId(url = "") {
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}

// The frame: a tenth of the way in (past a black first frame or a title
// card), at most 8 s, as a JPEG data: URL. Null when the file won't play.
export function frameOf(src, doc = globalThis.document) {
  return new Promise((resolve) => {
    const video = doc.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 15000);
    video.addEventListener("error", () => finish(null));
    video.addEventListener("loadedmetadata", () => {
      if (!video.videoWidth) return finish(null); // audio only
      video.currentTime = Math.min(8, (video.duration || 0) * 0.1 || 0.5);
    });
    video.addEventListener("seeked", () => {
      try {
        const canvas = doc.createElement("canvas");
        canvas.width = WIDTH;
        canvas.height = Math.round((WIDTH * video.videoHeight) / video.videoWidth);
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL("image/jpeg", 0.72));
      } catch {
        finish(null);
      }
    });
    video.src = src;
  });
}

// thumbFor(source) -> a URL for its picture, or "" (none to be had).
// Remembered per library entry; asked at most once per page for one that
// has none.
export function createThumbs({ frame = frameOf, fetchEntry = (id) => api(`/api/library/${id}`).then((r) => (r.ok ? r.json() : null)) } = {}) {
  const known = new Map(); // libraryId -> url | ""
  const pending = new Map();
  let queue = Promise.resolve();

  function thumbFor(source) {
    const id = source?.libraryId;
    if (!id) return Promise.resolve(fallback(source));
    if (known.has(id)) return Promise.resolve(known.get(id));
    if (!pending.has(id)) {
      const job = (queue = queue.then(async () => {
        let url = await idb("readonly", (s) => s.get(id));
        if (!url) {
          const entry = await fetchEntry(id).catch(() => null);
          url = entry?.videoUrl ? await frame(entry.videoUrl) : null;
          if (url) await idb("readwrite", (s) => s.put(url, id));
        }
        url ||= fallback(source);
        known.set(id, url);
        pending.delete(id);
        return url;
      }));
      pending.set(id, job);
    }
    return pending.get(id);
  }

  // Pictures of videos no longer listed.
  async function forgetExcept(ids) {
    const keep = new Set(ids);
    const keys = (await idb("readonly", (s) => s.getAllKeys())) || [];
    for (const key of keys) if (!keep.has(key)) await idb("readwrite", (s) => s.delete(key));
  }

  return { thumbFor, forgetExcept, cached: (id) => known.get(id) };
}

function fallback(source) {
  const id = youtubeId(source?.url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "";
}
