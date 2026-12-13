// The phone's Home: things to learn from in the language being studied —
// videos, podcasts, audiobooks and music (public/data/discover.json) — and
// the language itself, chosen from the badge in the top bar, which also
// tints the app lightly in that language's colours.
//
// The first half is plain data and decisions, tested under Node
// (test/phone-discover.test.mjs); setupDiscover at the end draws it.
//
// What "Learn" does depends on where the thing lives:
//   * a LibriVox recording (`audio`) is downloaded by the phone itself —
//     archive.org sends CORS headers — and goes in as a chosen file would, so
//     Groq writes its subtitles with no computer at all;
//   * a YouTube video is imported by Stele on the reader's computer, when this
//     phone is linked to it (remote.mjs), through the same link box a pasted
//     link uses; unlinked, it opens in YouTube and says how to link.
// Anything already in the Library opens from there instead.

import { youtubeId } from "./thumbs.mjs";

export const STUDY_KEY = "stele.phone.study";

// A language's look: its own name and greeting, a short badge, and two or
// three colours from the flags of the places it's spoken — used thinly (a
// wash behind the top bar, a stripe, the greeting card). `ink` is the one
// that tints a heading, when the first is too dark to read on a dark ground.
export const STUDY_THEMES = {
  zh: { native: "中文", badge: "中", hello: "你好！今天想學點什麼？", colors: ["#d7262e", "#f6c445"] },
  en: { native: "English", badge: "En", hello: "Hello! What shall we learn today?", colors: ["#1f3f8f", "#d22f3c", "#f4f1ea"] },
  es: { native: "Español", badge: "Es", hello: "¡Hola! ¿Qué quieres aprender hoy?", colors: ["#c8202f", "#f6bf26"] },
  fr: { native: "Français", badge: "Fr", hello: "Bonjour ! On apprend quoi aujourd’hui ?", colors: ["#2350a8", "#f4f1ea", "#e0393e"] },
  de: { native: "Deutsch", badge: "De", hello: "Hallo! Was lernen wir heute?", colors: ["#2b2522", "#d1262c", "#f2c230"], ink: "#d1262c" },
  pt: { native: "Português", badge: "Pt", hello: "Olá! O que vamos aprender hoje?", colors: ["#1f8a4c", "#f2c230", "#d1262c"] },
};

export const KINDS = [
  { id: "video", label: "Videos", note: "From YouTube" },
  { id: "podcast", label: "Podcasts", note: "Episodes to listen to" },
  { id: "audiobook", label: "Audiobooks", note: "Classics read aloud · no computer needed" },
  { id: "music", label: "Music", note: "Songs to sing along to" },
];
export const LEVELS = ["Beginner", "Intermediate", "Advanced"];

// The language studied: the reader's choice, else what the app is studying
// now, else Chinese — and only ever one Home has things for.
export function readStudy(storage, catalogue, fallback = "zh") {
  const has = (code) => Boolean(code && catalogue?.languages?.[code]?.length);
  let saved = "";
  try {
    saved = storage?.getItem(STUDY_KEY) || "";
  } catch {}
  if (has(saved)) return saved;
  if (has(fallback)) return fallback;
  return Object.keys(catalogue?.languages || {})[0] || "zh";
}
export function writeStudy(storage, code) {
  try {
    storage?.setItem(STUDY_KEY, code);
  } catch {}
}

export function itemsFor(catalogue, lang, { kind = "", level = "" } = {}) {
  return (catalogue?.languages?.[lang] || []).filter((item) => (!kind || item.kind === kind) && (!level || item.level === level));
}

// Its picture: YouTube's own, or the archive.org item's cover.
export function thumbFor(item) {
  if (item.youtube) return `https://i.ytimg.com/vi/${item.youtube}/hqdefault.jpg`;
  if (item.archive) return `https://archive.org/services/img/${encodeURIComponent(item.archive)}`;
  return "";
}

// Where it lives on the web, to watch or read about it there.
export function webPage(item) {
  if (item.youtube) return `https://www.youtube.com/watch?v=${item.youtube}`;
  if (item.archive) return `https://archive.org/details/${encodeURIComponent(item.archive)}`;
  return item.audio || "";
}

// What its "Learn" button does: "open" (already in the Library), "download"
// (the phone fetches it), "import" (the linked computer does), or "web"
// (nothing here can: open it on its site).
export function learnPlan(item, { linked = false, inLibrary = false } = {}) {
  if (inLibrary) return "open";
  if (item.audio) return "download";
  if (item.youtube) return linked ? "import" : "web";
  return "web";
}

// The file a downloaded recording becomes: its title is the Library row's.
export function fileName(item) {
  const ext = (item.audio?.match(/\.([a-z0-9]{2,4})(?:$|\?)/i)?.[1] || "mp3").toLowerCase();
  return `${String(item.title).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()}.${ext}`;
}

// The Library row it already is, if any: a YouTube video by its id (whatever
// else the link carries), a recording by the title it was saved under.
export function sourceFor(item, sources = []) {
  if (item.youtube) return sources.find((s) => s.url && youtubeId(s.url) === item.youtube) || null;
  if (item.audio) {
    const title = fileName(item).replace(/\.[a-z0-9]{2,4}$/i, "");
    return sources.find((s) => s.local && s.title === title) || null;
  }
  return null;
}

// Downloads a recording, telling `progress` (0–1, or null when the size is
// unknown) as it goes.
export async function download(url, { fetchImpl = globalThis.fetch, progress = () => {}, signal } = {}) {
  const res = await fetchImpl(url, { signal });
  if (!res.ok) throw new Error(`The download failed (HTTP ${res.status}).`);
  const type = res.headers.get("content-type") || "audio/mpeg";
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body?.getReader) return new Blob([await res.arrayBuffer()], { type });
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    progress(total ? Math.min(1, got / total) : null);
  }
  return new Blob(parts, { type });
}

// The CSS a language's look sets on <html>: three colours (the last repeats
// the first for two-colour flags) and the stripe drawn from them.
export function themeVars(code) {
  const theme = STUDY_THEMES[code] || STUDY_THEMES.zh;
  const [a, b, c = a] = theme.colors;
  return {
    "--study-ink": theme.ink || a,
    "--study-1": a,
    "--study-2": b,
    "--study-3": c,
    "--study-stripe": `linear-gradient(90deg, ${a} 0 33.3%, ${b} 33.3% 66.6%, ${c} 66.6%)`,
  };
}

export const minutesLabel = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${Math.max(1, m)} min`);

// ── Drawing it ──────────────────────────────────────────────────────────

const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const KIND_ICONS = {
  video: svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/>'),
  podcast: svg('<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5v3"/>'),
  audiobook: svg('<path d="M4 5.5c3-1 5.5-.5 8 1.5 2.5-2 5-2.5 8-1.5v13c-3-1-5.5-.5-8 1.5-2.5-2-5-2.5-8-1.5z"/><path d="M12 7v12.5"/>'),
  music: svg('<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>'),
};

function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) if (child != null) node.append(child);
  return node;
}

// hooks: languages (code → English name), sources() (the Library),
// linked() (is a computer linked), openSource(source), learnFile(file),
// importLink(url), linkComputer(), say(text).
export function setupDiscover(doc, root, hooks) {
  const storage = globalThis.localStorage;
  let catalogue = { languages: {} };
  let study = readStudy(storage, null, hooks.fallback?.() || "zh");
  let kind = "";
  let level = "";

  // ── The study-language badge, in the top bar.
  const badge = el(doc, "button", { id: "phoneStudy", class: "phone-study", type: "button", "aria-haspopup": "dialog" });
  // ── Home itself.
  const home = el(doc, "section", { id: "phoneDiscover", class: "phone-discover", "aria-label": "Things to learn from" });
  const hero = el(doc, "div", { class: "pd-hero" });
  const chips = el(doc, "div", { class: "pd-chips", role: "toolbar", "aria-label": "Show" });
  const levels = el(doc, "div", { class: "pd-levels", role: "toolbar", "aria-label": "Level" });
  const sections = el(doc, "div", { class: "pd-sections" });
  home.append(hero, chips, levels, sections);

  // ── The language sheet.
  const picker = el(doc, "div", { id: "phoneStudyPicker", class: "phone-add phone-study-picker", role: "dialog", "aria-modal": "true", "aria-label": "Language to learn", hidden: "" });
  const pickerPanel = el(doc, "div", { class: "phone-add-panel" });
  const pickerList = el(doc, "div", { class: "pd-lang-list", role: "listbox", "aria-label": "Languages" });
  const pickerCancel = el(doc, "button", { type: "button", class: "phone-add-cancel" }, "Cancel");
  pickerPanel.append(el(doc, "span", { class: "phone-add-grip", "aria-hidden": "true" }), el(doc, "h2", {}, "I’m learning…"), pickerList, pickerCancel);
  picker.append(pickerPanel);

  // ── One thing, opened.
  const sheet = el(doc, "div", { id: "phoneItem", class: "phone-add phone-item", role: "dialog", "aria-modal": "true", "aria-label": "Learn from this", hidden: "" });
  const sheetPanel = el(doc, "div", { class: "phone-add-panel" });
  sheet.append(sheetPanel);
  doc.body.append(picker, sheet);

  const open = (node) => {
    node.hidden = false;
    requestAnimationFrame(() => node.classList.add("open"));
  };
  const close = (node) => {
    if (node.hidden) return false;
    node.classList.remove("open");
    node.hidden = true;
    return true;
  };
  let busy = null;
  const closeSheet = () => {
    busy?.abort();
    busy = null;
    return close(sheet);
  };

  function applyTheme() {
    const theme = STUDY_THEMES[study] || STUDY_THEMES.zh;
    root.dataset.study = study;
    for (const [name, value] of Object.entries(themeVars(study))) root.style.setProperty(name, value);
    badge.innerHTML = "";
    badge.append(el(doc, "span", { class: "phone-study-dot", "aria-hidden": "true" }, theme.badge), el(doc, "span", { class: "phone-study-name" }, theme.native));
    badge.setAttribute("aria-label", `Learning ${hooks.languages[study] || theme.native}. Change language`);
    badge.title = `Learning ${hooks.languages[study] || theme.native}`;
  }

  function chip(parent, label, on, pick, extra = {}) {
    const button = el(doc, "button", { type: "button", class: "pd-chip", "aria-pressed": String(on), ...extra });
    button.innerHTML = extra["data-kind"] ? `${KIND_ICONS[extra["data-kind"]] || ""}<span></span>` : "<span></span>";
    button.querySelector("span").textContent = label;
    button.addEventListener("click", pick);
    parent.append(button);
  }

  // The picture as the box's background, over the language's colours: one
  // that doesn't load leaves the colours, and the labels on it are inside it.
  function thumbBox(item, extra = "") {
    const box = el(doc, "span", { class: `pd-thumb ${extra}`.trim(), "data-kind": item.kind, "aria-hidden": "true" });
    const src = thumbFor(item);
    if (src) box.style.setProperty("--thumb", `url("${src}")`);
    return box;
  }

  function card(item, wide) {
    const sources = hooks.sources();
    const saved = sourceFor(item, sources);
    const button = el(doc, "button", { type: "button", class: `pd-card${wide ? " pd-card-wide" : ""}`, "data-kind": item.kind });
    const picture = thumbBox(item);
    picture.insertAdjacentHTML("beforeend", `<i class="pd-kind">${KIND_ICONS[item.kind] || ""}</i>`);
    picture.append(el(doc, "span", { class: "pd-time" }, minutesLabel(item.minutes || 0)));
    if (saved) picture.append(el(doc, "span", { class: "pd-saved" }, saved.status === "ready" ? "In Library" : "Importing…"));
    const text = el(doc, "span", { class: "pd-text" }, el(doc, "b", {}, item.title), el(doc, "small", {}, `${item.by} · `, el(doc, "span", { class: `pd-level pd-level-${String(item.level).toLowerCase()}` }, item.level)));
    button.append(picture, text);
    button.addEventListener("click", () => openItem(item));
    return button;
  }

  // What the cards say about the Library ("In Library", "Importing…"), so a
  // change there redraws them — and only then: a redraw puts every row back
  // at its start, and an import's progress changes the Library many times.
  let drawnFor = "";
  const librarySignature = () =>
    itemsFor(catalogue, study)
      .map((item) => sourceFor(item, hooks.sources())?.status || "")
      .join(",");
  function refresh() {
    if (librarySignature() === drawnFor) return;
    const scrolled = [...sections.querySelectorAll(".pd-row")].map((row) => row.scrollLeft);
    render();
    sections.querySelectorAll(".pd-row").forEach((row, i) => (row.scrollLeft = scrolled[i] || 0));
  }

  function render() {
    drawnFor = librarySignature();
    applyTheme();
    const theme = STUDY_THEMES[study] || STUDY_THEMES.zh;
    const name = hooks.languages[study] || theme.native;
    hero.innerHTML = "";
    const all = itemsFor(catalogue, study);
    const hello = el(doc, "p", { class: "pd-hello", lang: study }, theme.hello);
    hero.append(
      el(doc, "span", { class: "pd-stripe", "aria-hidden": "true" }),
      hello,
      el(doc, "h2", {}, `Learn ${name} from real things`),
      el(doc, "p", { class: "pd-hero-note" }, `${all.length} picks. Tap one and Stele writes out every word for you to tap.`),
    );
    chips.innerHTML = "";
    chip(chips, "All", !kind, () => ((kind = ""), render()));
    for (const k of KINDS) {
      if (!itemsFor(catalogue, study, { kind: k.id }).length) continue;
      chip(chips, k.label, kind === k.id, () => ((kind = kind === k.id ? "" : k.id), render()), { "data-kind": k.id });
    }
    levels.innerHTML = "";
    for (const l of LEVELS) {
      if (!itemsFor(catalogue, study, { level: l }).length) continue;
      chip(levels, l, level === l, () => ((level = level === l ? "" : l), render()), { class: `pd-chip pd-chip-level pd-level-${l.toLowerCase()}` });
    }
    sections.innerHTML = "";
    const shown = KINDS.filter((k) => !kind || k.id === kind);
    let any = false;
    for (const k of shown) {
      const items = itemsFor(catalogue, study, { kind: k.id, level });
      if (!items.length) continue;
      any = true;
      const section = el(doc, "section", { class: "pd-section", "data-kind": k.id });
      section.append(el(doc, "h3", {}, el(doc, "span", {}, k.label), el(doc, "small", {}, k.note)));
      const row = el(doc, "div", { class: kind ? "pd-grid" : "pd-row" });
      for (const item of items) row.append(card(item, Boolean(kind)));
      section.append(row);
      sections.append(section);
    }
    if (!any) sections.append(el(doc, "p", { class: "phone-empty" }, `Nothing at the ${level.toLowerCase()} level here yet. Try another level, or tap ＋ to add your own.`));
  }

  function renderPicker() {
    pickerList.innerHTML = "";
    for (const code of Object.keys(catalogue.languages)) {
      const theme = STUDY_THEMES[code];
      if (!theme) continue;
      const n = itemsFor(catalogue, code).length;
      const row = el(doc, "button", { type: "button", role: "option", class: "pd-lang", "data-lang": code, "aria-selected": String(code === study) });
      for (const [k, v] of Object.entries(themeVars(code))) row.style.setProperty(k, v);
      row.append(
        el(doc, "span", { class: "phone-study-dot", "aria-hidden": "true" }, theme.badge),
        el(doc, "span", { class: "pd-lang-text" }, el(doc, "b", { lang: code }, theme.native), el(doc, "small", {}, `${hooks.languages[code] || code} · ${n} things to learn from`)),
        el(doc, "span", { class: "pd-lang-check", "aria-hidden": "true" }, code === study ? "✓" : ""),
      );
      row.addEventListener("click", () => choose(code));
      pickerList.append(row);
    }
  }

  function choose(code) {
    close(picker);
    if (code === study) return;
    study = code;
    writeStudy(storage, code);
    kind = "";
    level = "";
    render();
    globalThis.scrollTo?.(0, 0);
    hooks.changed?.(code);
  }

  function openItem(item) {
    const saved = sourceFor(item, hooks.sources());
    const plan = learnPlan(item, { linked: hooks.linked(), inLibrary: Boolean(saved) });
    sheetPanel.innerHTML = "";
    const picture = thumbBox(item, "pd-sheet-thumb");
    picture.insertAdjacentHTML("beforeend", `<i class="pd-kind">${KIND_ICONS[item.kind] || ""}</i>`);
    const kindName = KINDS.find((k) => k.id === item.kind)?.label.replace(/s$/, "") || "";
    const facts = el(doc, "p", { class: "pd-facts" }, `${kindName} · ${minutesLabel(item.minutes || 0)} · `, el(doc, "span", { class: `pd-level pd-level-${String(item.level).toLowerCase()}` }, item.level));
    const how = el(doc, "p", { class: "pd-how" });
    const status = el(doc, "p", { class: "pd-status", role: "status", hidden: "" });
    const bar = el(doc, "span", { class: "pd-bar", hidden: "" }, el(doc, "b"));
    const go = el(doc, "button", { type: "button", class: "pd-go" });
    const page = el(doc, "a", { class: "pd-web", href: webPage(item), target: "_blank", rel: "noopener noreferrer" }, item.youtube ? "Open in YouTube" : "Open on archive.org");
    const cancel = el(doc, "button", { type: "button", class: "phone-add-cancel" }, "Close");
    cancel.addEventListener("click", closeSheet);
    sheetPanel.append(el(doc, "span", { class: "phone-add-grip", "aria-hidden": "true" }), picture, el(doc, "h2", { lang: study }, item.title), el(doc, "p", { class: "pd-by" }, item.by), facts, how, bar, status, go);

    if (plan === "open") {
      how.textContent = saved.status === "ready" ? "It’s in your Library, with its subtitles." : "It’s on its way into your Library.";
      go.textContent = saved.status === "ready" ? "Open it" : "See it in the Library";
      go.addEventListener("click", () => {
        closeSheet();
        hooks.openSource(saved);
      });
      sheetPanel.append(page);
    } else if (plan === "download") {
      how.textContent = "A free recording from LibriVox. Stele downloads it to this phone and writes out every word, so you can tap any of them.";
      go.textContent = "Learn with Stele";
      go.addEventListener("click", async () => {
        if (busy) return;
        busy = new AbortController();
        go.disabled = true;
        go.textContent = "Downloading…";
        bar.hidden = false;
        status.hidden = true;
        try {
          const blob = await download(item.audio, {
            signal: busy.signal,
            progress: (part) => {
              bar.firstChild.style.width = part == null ? "100%" : `${Math.round(part * 100)}%`;
              bar.classList.toggle("pd-bar-unknown", part == null);
            },
          });
          busy = null;
          closeSheet();
          hooks.learnFile(new File([blob], fileName(item), { type: blob.type || "audio/mpeg" }));
        } catch (error) {
          if (error?.name === "AbortError") return;
          busy = null;
          go.disabled = false;
          go.textContent = "Try again";
          bar.hidden = true;
          status.hidden = false;
          status.textContent = `${error?.message || "The download didn’t work."} Check the connection and try again.`;
        }
      });
      sheetPanel.append(page);
    } else if (plan === "import") {
      how.textContent = "Stele on your computer downloads it and writes its subtitles, then it’s kept on this phone too. It shows in your Library while it works.";
      go.textContent = "Learn with Stele";
      go.addEventListener("click", () => {
        closeSheet();
        hooks.importLink(webPage(item));
      });
      sheetPanel.append(page);
    } else {
      how.textContent = "A phone can’t download from YouTube itself. Link this phone to Stele on your computer and it’s one tap: the computer fetches it and writes the subtitles.";
      go.textContent = "Link to my computer";
      go.addEventListener("click", () => {
        closeSheet();
        hooks.linkComputer();
      });
      page.classList.add("pd-web-main");
      page.textContent = "Watch it in YouTube";
      sheetPanel.append(page);
    }
    sheetPanel.append(cancel);
    open(sheet);
    go.focus({ preventScroll: true });
  }

  badge.addEventListener("click", () => {
    renderPicker();
    open(picker);
    pickerList.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
  });
  picker.addEventListener("click", (event) => {
    if (event.target === picker || event.target === pickerCancel) close(picker);
  });
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet) closeSheet();
  });

  applyTheme();
  const loaded = fetch(new URL("../../data/discover.json", import.meta.url))
    .then((res) => (res.ok ? res.json() : { languages: {} }))
    .catch(() => ({ languages: {} }))
    .then((data) => {
      catalogue = data;
      const was = study;
      study = readStudy(storage, catalogue, hooks.fallback?.() || "zh");
      render();
      if (study !== was) hooks.changed?.(study);
      return catalogue;
    });

  return {
    badge,
    home,
    render,
    refresh,
    loaded,
    get study() {
      return study;
    },
    // Android's Back, and the shell's: closes what's open first.
    back: () => close(picker) || closeSheet(),
  };
}
