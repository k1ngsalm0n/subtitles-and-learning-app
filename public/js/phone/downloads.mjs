// Settings → Your computer, in the Android app: the phone's own yt-dlp
// (native.mjs) — which version, a button that runs every check in order and
// says which link of the chain broke, and one that fetches the newest yt-dlp
// (YouTube breaks old copies within weeks). Built here rather than in
// index.html: only the Android app has it, and the page's markup is shared.

import { api } from "../backend.mjs";

const MARK = { ok: "✔", failed: "✖", skipped: "·" };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// -> { available, version, abi } (available false in a browser).
export async function phoneYtdlp() {
  return api("/api/ytdlp")
    .then((r) => r.json())
    .catch(() => ({ available: false }));
}

export async function renderPhoneDownloads(section) {
  if (!section) return null;
  const info = await phoneYtdlp();
  let box = section.querySelector("#phoneDownloads");
  if (!info.available) {
    box?.remove();
    return info;
  }
  if (!box) {
    box = el("div", { id: "phoneDownloads", className: "phone-downloads" });
    box.style.cssText = "margin:16px 0;padding-top:12px;border-top:1px solid var(--border)";
    section.querySelector(".settings-actions")?.before(box);
  }
  const state = el("p", { className: "data-note", textContent: `This phone downloads links itself, with yt-dlp ${info.version}.` });
  // Styled here, not in phone.css (the look is the reader's own work).
  const list = el("ul", { className: "phone-downloads-steps" });
  list.style.cssText = "list-style:none;padding:0;margin:8px 0;display:grid;gap:6px;line-height:1.4";
  list.setAttribute("aria-live", "polite");
  const check = el("button", { type: "button", textContent: "Check downloads" });
  const update = el("button", { type: "button", textContent: "Update yt-dlp" });

  check.addEventListener("click", async () => {
    check.disabled = update.disabled = true;
    list.replaceChildren(el("li", { className: "muted", textContent: "Checking each step… (about half a minute)" }));
    const res = await api("/api/ytdlp", post({ action: "diagnose" })).then((r) => r.json()).catch((e) => ({ error: e.message }));
    list.replaceChildren(
      ...(res.steps || []).map((s) =>
        el("li", { className: `step-${s.status}` }, `${MARK[s.status] || "?"} ${s.name}: `, el("span", { className: "muted", textContent: s.detail || s.status })),
      ),
    );
    if (res.error) list.append(el("li", { className: "step-failed", textContent: `✖ ${res.error}` }));
    const failed = (res.steps || []).find((s) => s.status === "failed");
    if (failed?.name === "YouTube" || failed?.name === "yt-dlp") list.append(el("li", { className: "muted", textContent: "Try “Update yt-dlp”: YouTube often changes in ways only a newer yt-dlp handles." }));
    check.disabled = update.disabled = false;
  });

  update.addEventListener("click", async () => {
    check.disabled = update.disabled = true;
    state.textContent = "Fetching the newest yt-dlp…";
    const res = await api("/api/ytdlp", post({ action: "update" })).then((r) => r.json()).catch((e) => ({ error: e.message }));
    state.textContent = res.error
      ? `Couldn't update: ${res.error}`
      : res.updated
        ? `Updated: yt-dlp ${res.before} → ${res.after}.`
        : `yt-dlp ${res.after} is already the newest.`;
    check.disabled = update.disabled = false;
  });

  box.replaceChildren(el("h3", { textContent: "Downloading on this phone" }), state, list, el("div", { className: "settings-actions" }, check, update));
  return info;
}

const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
