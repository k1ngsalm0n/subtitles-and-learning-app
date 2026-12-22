// The phone edition's link to a computer running Stele (server/link.mjs).
//
// A phone can't run yt-dlp, so a pasted link is imported by the computer,
// over Tailscale, and the finished video — subtitles, translation, word
// timings and the file — is copied into this phone's own storage. From then
// on it opens like a video transcribed here, with the computer off.
//
// The link arrives in the address's hash from the computer's QR code:
// #link=<base64url {"u": "https://pc.tailnet.ts.net", "t": token}>. Only
// https ts.net addresses are taken: a link pointing anywhere else would hand
// the links you import, and the videos you keep, to someone else's server.

export const LINK_STORAGE_KEY = "stele.phone.computer";

const TOKEN = /^[A-Za-z0-9_-]{32,}$/;

export function validComputer(value) {
  if (!value || typeof value !== "object" || !TOKEN.test(String(value.token || ""))) return null;
  let url;
  try {
    url = new URL(value.url);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".ts.net") || url.username || url.password) return null;
  return { url: url.origin, token: value.token };
}

// "#link=…" -> { url, token } | null
export function readLinkHash(hash) {
  const m = /^#?link=([A-Za-z0-9_-]+)$/.exec(String(hash || ""));
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const text = new TextDecoder().decode(Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)));
    const offer = JSON.parse(text);
    return validComputer({ url: offer?.u, token: offer?.t });
  } catch {
    return null;
  }
}

// The offer word of "#link=<offer>", or "" — what the Android app is handed.
export function linkOffer(hash) {
  const m = /^#?link=([A-Za-z0-9_-]+)$/.exec(String(hash || ""));
  return m && readLinkHash(hash) ? m[1] : "";
}

// A QR code opens in the phone's browser, never in the Stele app. From the
// browser, this address hands the same offer to the app (MainActivity's
// stele://link filter); with no app installed, Chrome stays on `fallback`.
export function appLinkUrl(offer, fallback) {
  const back = fallback ? `S.browser_fallback_url=${encodeURIComponent(fallback)};` : "";
  return `intent://link/${offer}#Intent;scheme=stele;package=app.stele;${back}end`;
}

export function localComputer(storage = globalThis.localStorage) {
  return {
    get() {
      try {
        return validComputer(JSON.parse(storage.getItem(LINK_STORAGE_KEY) || "null"));
      } catch {
        return null;
      }
    },
    set(value) {
      if (value == null) storage.removeItem(LINK_STORAGE_KEY);
      else storage.setItem(LINK_STORAGE_KEY, JSON.stringify(value));
    },
  };
}

export const UNREACHABLE =
  "Couldn't reach your computer. Is it on, with Stele running, and Tailscale connected on this phone?";
export const NOT_LINKED =
  "Importing links needs your computer: on it, press 📱 and scan the Phone edition code with this phone.";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

// One request to the linked computer. Throws UNREACHABLE when it can't be
// reached at all (a fetch that rejects: offline, Tailscale off, the
// browser's own refusal of a private address).
export async function askComputer(computer, path, init = {}, fetchImpl = globalThis.fetch) {
  try {
    return await fetchImpl(`${computer.url}${path}`, {
      ...init,
      credentials: "omit",
      headers: { ...(init.headers || {}), "X-Stele-Link": computer.token },
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
}

// Read a Response's body with progress: onBytes(done, total).
async function readBlob(response, onBytes) {
  const total = Number(response.headers.get("content-length")) || 0;
  const type = response.headers.get("content-type") || "";
  if (!response.body?.getReader) return response.blob();
  const reader = response.body.getReader();
  const chunks = [];
  let done = 0;
  let last = 0;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    chunks.push(value);
    done += value.byteLength;
    // A video arrives in thousands of chunks; a stage line per percent.
    if (total && (done - last) / total >= 0.01) {
      last = done;
      onBytes(done, total);
    }
  }
  return new Blob(chunks, type ? { type } : {});
}

// POST /api/import-url, for a phone: the computer's own progress stream,
// passed along line for line, then the copy onto this phone, then the same
// terminal {stage:"done"} line a computer's import ends with.
export async function remoteImport({ computer, body, store, fetchImpl = globalThis.fetch, now = () => Date.now() }) {
  let response;
  try {
    response = await askComputer(computer, "/api/import-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, fetchImpl);
  } catch (error) {
    return json({ error: error.message }, 502);
  }
  if (!response.ok) {
    const failed = await response.json().catch(() => ({}));
    return json({ error: failed.error || `Your computer answered ${response.status}.` }, response.status);
  }
  if (!response.body?.getReader) return json({ error: "This browser can't read the import's progress." }, 500);

  const encoder = new TextEncoder();
  let controller;
  const write = (event) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));

  const keep = async (result) => {
    const id = result.libraryId;
    if (!/^[0-9a-f]{32}$/.test(String(id || ""))) throw new Error("Your computer finished but didn't save the video.");
    write({ stage: "working", message: "Copying it to this phone…" });
    // The saved entry, not the stream's result: it's what the computer would
    // open again (with Claude's line fixes laid over, if any).
    const saved = await askComputer(computer, `/api/library/${id}`, {}, fetchImpl);
    const entry = saved.ok ? await saved.json() : result;
    const videoPath = String(entry.videoUrl || result.videoUrl || "");
    let media = null;
    let note = "";
    if (/^\/videos\/[0-9a-f]{32}\.[A-Za-z0-9]{2,5}$/.test(videoPath)) {
      const file = await askComputer(computer, videoPath, {}, fetchImpl);
      if (file.ok) {
        media = await readBlob(file, (done, total) =>
          write({ stage: "working", message: "Copying the video to this phone…", done, total }),
        );
      } else note = "The video file couldn't be copied; the subtitles were.";
    }
    const { stage, libraryId, ...rest } = { ...result, ...entry };
    const kept = { ...rest, id, videoUrl: "", importedAt: now(), fromComputer: true };
    await store.putEntry(kept);
    if (media) {
      try {
        await store.putMedia(id, media);
      } catch {
        note = "This phone is out of room for the video; the subtitles were kept.";
      }
    }
    if (note) write({ stage: "working", message: note });
    write({ stage: "done", libraryId: id, ...kept });
  };

  const run = async () => {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;
    const handle = async (line) => {
      if (!line.trim()) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (event?.stage === "done") {
        finished = true;
        await keep(event);
      } else if (event?.stage === "error") {
        finished = true;
        write(event);
      } else if (event?.stage === "working") {
        write(event);
      }
      // "partial" lines (provisional subtitles) aren't passed on: the queue
      // runs in the background and never shows them.
    };
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch {
        throw new Error("The connection to your computer dropped. The import carries on there; add the link again to fetch it.");
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) await handle(line);
    }
    await handle(buffer);
    if (!finished) throw new Error("Your computer stopped answering before the import finished.");
  };

  return new Response(
    new ReadableStream({
      start(c) {
        controller = c;
        run()
          .catch((error) => write({ stage: "error", error: error.message || "The import failed." }))
          .finally(() => controller.close());
      },
    }),
    { status: 200, headers: { "Content-Type": "application/x-ndjson; charset=utf-8" } },
  );
}
