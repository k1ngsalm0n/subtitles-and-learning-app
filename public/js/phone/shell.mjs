// The phone edition's frame (and so the Android app's): the look chosen for
// it, "design C — Immersive". Home is things to learn from in the language
// studied (discover.mjs); the Library is a feed of the reader's own videos,
// with a yellow ＋ in the bar to add one; a video plays full screen with its line written
// big over the picture, words tapped right there; swipe up or down for the
// next or previous line, and the buttons down the side replay the line, slow
// or speed it (½× steps), hide the pinyin, save it, or list its new words.
// The transcript under the picture scrolls: the spoken line is followed, a
// scroll away stops following and pauses, and ▶ then starts from the line
// scrolled to. Reviews take a swipe:
// left Forgot, right Got it. phone.css draws it; this module adds the few
// elements it needs and keeps <html data-phone-screen="discover|library|player"> and
// the tabs in step with the app.
//
// Nothing here replaces the app's own controls. The tabs press the hidden
// .nav-tab buttons (switchView in main.mjs stays the one way to change view);
// the transcript itself is the subtitle over the video — phone.css shows only
// its current line — so word taps, the karaoke sweep and the word pop-up are
// the app's own; and the side buttons and swipes go through the same keys and
// buttons a computer uses (→ next line, R replay, Save Line, "N new words").

import { state, studyCards, saveCards } from "../state.mjs";
import { api } from "../backend.mjs";
import { cardLanguage } from "../carddata.mjs";
import { createThumbs } from "./thumbs.mjs";
import { setupDiscover, STUDY_KEY } from "./discover.mjs";
import { setupTranslation } from "./translation.mjs";
import { setupPictureText } from "./picturetext.mjs";
import { displayText, displayTranslation } from "../zhscript.mjs";
import { LANGUAGES } from "../languages.mjs";

// Playback speed, in the half steps the Slow and Fast buttons take.
export const SPEEDS = [0.5, 1, 1.5, 2];
export function stepSpeed(rate, dir) {
  const at = SPEEDS.findIndex((s) => Math.abs(s - rate) < 0.01);
  const i = at < 0 ? SPEEDS.indexOf(1) : at;
  return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + dir))];
}
const speedLabel = (rate) => `${String(rate).replace(/^0\./, ".")}×`;

const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICONS = {
  home: svg('<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5V19h11V9.5"/>'),
  library: svg('<rect x="3.5" y="4.5" width="17" height="11" rx="2"/><path d="M10.5 7.5v5l4-2.5z"/><path d="M5 19h14"/>'),
  add: svg('<path d="M12 5v14M5 12h14"/>'),
  cards: svg('<rect x="6" y="4" width="12" height="16" rx="2.5"/><path d="M3.5 7.5v10A2.5 2.5 0 0 0 6 20"/>'),
  settings: svg('<path d="M18.88 9.87L21.36 10.39L21.36 13.61L18.88 14.13L18.37 15.36L19.76 17.48L17.48 19.76L15.36 18.37L14.13 18.88L13.61 21.36L10.39 21.36L9.87 18.88L8.64 18.37L6.52 19.76L4.24 17.48L5.63 15.36L5.12 14.13L2.64 13.61L2.64 10.39L5.12 9.87L5.63 8.64L4.24 6.52L6.52 4.24L8.64 5.63L9.87 5.12L10.39 2.64L13.61 2.64L14.13 5.12L15.36 5.63L17.48 4.24L19.76 6.52L18.37 8.64Z"/><circle cx="12" cy="12" r="3"/>'),
  appearance: svg('<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.6-1.1-2.7 0-1 .8-1.6 1.8-1.6h2a4 4 0 0 0 4-4c0-4-3.8-7-8.5-7z"/><circle cx="8" cy="10" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16" cy="10" r="1"/>'),
  data: svg('<path d="M4 8l8-4 8 4-8 4z"/><path d="M4 12l8 4 8-4M4 16l8 4 8-4"/>'),
  groq: svg('<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H20M17 12v3M20 12v2.5"/>'),
  computer: svg('<rect x="4.5" y="5" width="15" height="10" rx="1.5"/><path d="M2.5 19h19"/>'),
  replay: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>'),
  fast: svg('<path d="M4 7l6 5-6 5z"/><path d="M12 7l6 5-6 5z"/><path d="M20.5 6.5v11"/>'),
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  pause: svg('<path d="M8 5.5v13M16 5.5v13" stroke-width="3.2"/>'),
  slow: svg('<path d="M3 16.5h13.5a3.5 3.5 0 0 0 0-7c-1 0-1.8.3-2.5.9"/><path d="M5 16.5a5.5 5.5 0 0 1 11 0"/><path d="M19.5 9.6l1.6-1.6"/>'),
  pinyin: svg('<path d="M8 5.5h8"/><circle cx="11" cy="14.5" r="4.5"/><path d="M15.5 10v9"/>'),
  save: svg('<path d="M7 4h10v16l-5-3.5L7 20z"/>'),
  words: svg('<path d="M5 6h14M5 12h14M5 18h9"/>'),
  film: svg('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>'),
  picture: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M3.5 16.5l4.5-4a2 2 0 0 1 2.7 0l9.8 8"/>'),
  camera: svg('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/>'),
  paste: svg('<rect x="6" y="5" width="12" height="15" rx="2"/><path d="M9.5 5V3.5h5V5"/><path d="M9 11h6M9 14.5h4"/>'),
};

// The flashcard turn: out to edge-on, then in from the other edge with a
// little overshoot. phone.css has the same for whole screens.
const FLIP_OUT = (dir) => [
  { transform: "perspective(900px) rotateY(0deg) scale(1)", filter: "brightness(1)" },
  { transform: `perspective(900px) rotateY(${-90 * dir}deg) scale(.88)`, filter: "brightness(.6)" },
];
const FLIP_IN = (dir) => [
  { transform: `perspective(900px) rotateY(${90 * dir}deg) scale(.88)`, filter: "brightness(.6)" },
  { transform: `perspective(900px) rotateY(${-8 * dir}deg) scale(1.01)`, offset: 0.7 },
  { transform: "perspective(900px) rotateY(0deg) scale(1)", filter: "brightness(1)" },
];

export function setupPhoneShell(doc = globalThis.document) {
  const root = doc.documentElement;
  const $ = (sel) => doc.querySelector(sel);
  const topbar = $(".topbar");
  if (!topbar || root.dataset.phoneShell) return null;
  root.dataset.phoneShell = "on";
  // Home is "discover" (things to learn from, discover.mjs); "library" is
  // the reader's own videos; "player" a video full screen.
  root.dataset.phoneScreen = "discover";
  // Where the player goes back to: the screen it was opened from, and the
  // Library for anything just added (it is there now).
  let lastHome = "discover";
  const video = $("#video");

  // ── Top bar (Home, Cards, Settings): back, title, languages, ⚙.
  const back = el(doc, "button", { id: "phoneBack", class: "phone-back", type: "button", "aria-label": "Back" }, "‹");
  const title = el(doc, "span", { id: "phoneTitle", class: "phone-title" }, "Stele");
  const titleSub = el(doc, "small", { id: "phoneTitleSub", class: "phone-title-sub" });
  const mark = el(doc, "span", { class: "phone-mark", "aria-hidden": "true" });
  mark.innerHTML = $(".brand-mark")?.innerHTML || "";
  const heading = el(doc, "div", { class: "phone-heading" }, mark, el(doc, "div", { class: "phone-heading-text" }, title, titleSub));
  const langs = el(doc, "button", { id: "phoneLangs", class: "phone-chip", type: "button", "aria-expanded": "false", title: "Languages" });
  topbar.prepend(back, heading);
  topbar.append(langs);

  // ── Bottom bar: Home, Library, a big ＋, Cards, Settings.
  const nav = el(doc, "nav", { class: "phone-nav", "aria-label": "Main views" });
  for (const [tab, label] of [["study", "Home"], ["library", "Library"], ["add", "Add a video"], ["cards", "Cards"], ["settings", "Settings"]]) {
    const button = el(doc, "button", { type: "button", class: `phone-tab phone-tab-${tab}`, "data-tab": tab, "aria-label": label });
    if (tab === "settings") button.id = "phoneSettings";
    button.innerHTML = ICONS[tab === "study" ? "home" : tab];
    if (tab !== "add") button.append(el(doc, "span", { class: "phone-tab-label", "aria-hidden": "true" }, label));
    nav.append(button);
  }
  // Cards due, on the Cards tab (it used to be a button in the top bar).
  const badge = el(doc, "span", { class: "phone-badge", "aria-hidden": "true" });
  badge.hidden = true;
  nav.querySelector(".phone-tab-cards").append(badge);
  doc.body.append(nav);

  // ── ＋: what to learn from. A video or audio file, a link (through the
  // computer), a picture or screenshot from the gallery, a photo taken now,
  // or a picture copied to the clipboard. Pictures go through the app's own
  // image reader (#imageInput → /api/ocr-image), the way a computer's Images
  // mode does.
  const camera = el(doc, "input", { id: "phoneCamera", type: "file", accept: "image/*", capture: "environment", hidden: "" });
  const sheet = el(doc, "div", { id: "phoneAdd", class: "phone-add", role: "dialog", "aria-modal": "true", "aria-label": "Add something to learn from", hidden: "" });
  const sheetPanel = el(doc, "div", { class: "phone-add-panel" });
  sheetPanel.append(el(doc, "span", { class: "phone-add-grip", "aria-hidden": "true" }), el(doc, "h2", {}, "Learn from…"));
  const ADD_CHOICES = [
    ["file", "film", "A video or audio file", "From this phone. Stele writes its subtitles."],
    ["link", "link", "A link", "YouTube and other sites, through Stele on your computer."],
    ["picture", "picture", "A picture or screenshot", "From your gallery. Stele reads the text in it."],
    ["photo", "camera", "Take a photo", "A sign, a menu, a page: Stele reads it."],
    ["paste", "paste", "Paste a copied picture", "A screenshot or image you copied."],
  ];
  const addButtons = {};
  for (const [id, icon, label, note] of ADD_CHOICES) {
    const button = el(doc, "button", { type: "button", class: "phone-add-choice", "data-add": id });
    button.innerHTML = `<i>${ICONS[icon]}</i>`;
    button.append(el(doc, "span", {}, el(doc, "b", {}, label), el(doc, "small", {}, note)));
    addButtons[id] = button;
    sheetPanel.append(button);
  }
  const sheetNote = el(doc, "p", { class: "phone-add-note", role: "status" });
  sheetNote.hidden = true;
  const sheetCancel = el(doc, "button", { type: "button", class: "phone-add-cancel" }, "Cancel");
  sheetPanel.append(sheetNote, sheetCancel);
  sheet.append(sheetPanel);
  doc.body.append(sheet, camera);

  // ── Home: what's open now first, then every video, as big cards.
  const resume = el(doc, "button", { id: "phoneContinue", class: "phone-continue phone-reel", type: "button" });
  const empty = el(doc, "p", { id: "phoneEmpty", class: "phone-empty" }, "Tap ＋ to add a video, a link or a picture. Stele writes out its words, and you tap any of them to learn it.");
  const head = $("#videoListHead");
  head?.parentNode.insertBefore(resume, head);
  head?.parentNode.insertBefore(empty, head);

  // ── Home: things to learn from, in the language chosen from the badge.
  const discover = setupDiscover(doc, root, {
    languages: Object.fromEntries(LANGUAGES.map((l) => [l.code, l.name])),
    fallback: () => state.learningLang,
    sources: () => state.sources || [],
    linked: () => root.dataset.linked === "yes",
    openSource,
    learnFile,
    importLink,
    linkComputer: () => openSettingsPage("computer"),
    changed: () => {
      // Cards follows the language studied: only its cards, due count and all.
      state.cardLanguage = discover.study;
      refreshCards();
      render();
    },
  });
  // The saved choice, before the catalogue that checks it has loaded.
  state.cardLanguage = readSavedStudy() || discover.study;
  // Redrawn through ui.mjs, imported only when needed: importing it here
  // would start its modules (tts.mjs asks for /api/voices) before boot.mjs
  // has put the phone's engine behind api(). Before main.mjs has started
  // there's nothing drawn to redraw.
  function refreshCards() {
    import("../ui.mjs").then((ui) => {
      try {
        ui.renderAll();
      } catch {}
    });
  }
  // Cards saved before cards kept their language: the video each came from
  // knows it. Asked once, a little after start, from this phone's own store.
  setTimeout(() => stampCardLanguages().catch(() => {}), 3000);
  async function stampCardLanguages() {
    const languages = new Map();
    let stamped = 0;
    for (const card of state.cards) {
      if (card.language) continue;
      const libraryId = state.sources?.find((s) => s.id === card.sourceId)?.libraryId;
      let language = "";
      if (/^[0-9a-f]{32}$/.test(libraryId || "")) {
        if (!languages.has(libraryId)) {
          const res = await api(`/api/library/${libraryId}`).catch(() => null);
          languages.set(libraryId, res?.ok ? (await res.json().catch(() => ({}))).language || "" : "");
        }
        language = languages.get(libraryId);
      }
      language ||= cardLanguage(card);
      if (!language) continue;
      card.language = language;
      stamped += 1;
    }
    if (!stamped) return;
    saveCards();
    refreshCards();
    render();
  }
  topbar.insertBefore(discover.badge, langs);
  $("#studyView .workspace")?.prepend(discover.home);

  // ── The player: a bar over the top, buttons down the side, progress along the bottom.
  const stage = el(doc, "div", { class: "phone-stage" });
  const stageBack = el(doc, "button", { id: "phoneStageBack", class: "phone-pill phone-home-pill", type: "button", "aria-label": "Home: your videos" });
  // The languages: what it's in, what it's translated into, and a sheet to
  // change that (translation.mjs).
  const translation = setupTranslation(doc, root, { languages: LANGUAGES });
  const subsToggle = translation.pill;
  // 简 / 繁: the transcript's own script switch (#zhScriptToggle, in the
  // toolbar a phone doesn't show), pressed from here.
  const scriptToggle = el(doc, "button", { id: "phoneScript", class: "phone-pill phone-script", type: "button" });
  scriptToggle.innerHTML = '<span lang="zh-Hans">简</span><span lang="zh-Hant">繁</span>';
  const top = el(doc, "div", { class: "phone-stage-top" }, stageBack, el(doc, "div", { class: "phone-stage-right" }, scriptToggle, subsToggle));
  const side = el(doc, "div", { class: "phone-side" });
  const sideButtons = {};
  for (const [name, label] of [["replay", "Replay"], ["slow", "Slow"], ["fast", "Fast"], ["pinyin", "Pinyin"], ["save", "Save"], ["words", "Words"]]) {
    const button = el(doc, "button", { type: "button", class: "phone-side-button", "data-side": name, "aria-label": label });
    button.innerHTML = `<i>${ICONS[name]}</i><span>${label}</span>`;
    button.dataset.label = label;
    sideButtons[name] = button;
    side.append(button);
  }
  const bar = el(doc, "div", { class: "phone-progress", role: "slider", "aria-label": "Position in the video" }, el(doc, "b"));
  const hint = el(doc, "div", { class: "phone-play-hint", "aria-hidden": "true" }, "▶");
  // A recording with no picture (an audiobook, a podcast): no picture area,
  // just the transcript, and this to play or pause it, between the time
  // gone and the whole length.
  const audioBar = el(doc, "div", { class: "phone-audio-bar" });
  const audioPlay = el(doc, "button", { id: "phoneAudioPlay", class: "phone-audio-play", type: "button", "aria-label": "Play" });
  const audioAt = el(doc, "span", { class: "phone-audio-time" }, "0:00");
  const audioLength = el(doc, "span", { class: "phone-audio-time" }, "0:00");
  audioBar.append(audioAt, audioPlay, audioLength);
  // A picture's translation over the picture itself (picturetext.mjs).
  const pictureText = setupPictureText(doc, root, {
    state,
    image: $("#imageView"),
    display: (line) => displayTranslation(line) || line.translation || "",
    original: (line) => displayText(line) || line.text,
  });
  stage.append(top, side, bar, hint, audioBar, pictureText.switcher);
  $(".media-pane")?.append(pictureText.layer, stage);
  if (video) {
    // The bar and a tap on the picture are the controls; the browser's own
    // would sit over the subtitles.
    video.controls = false;
    video.setAttribute("playsinline", "");
    // Android's WebView paints a grey play button of its own over a video
    // that hasn't started; a blank poster keeps the picture ours.
    if (!video.getAttribute("poster")) video.setAttribute("poster", "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
  }

  const currentView = () => $(".nav-tab.active")?.dataset.view || root.dataset.view || "study";
  // A file just chosen has no Videos-list entry until it's transcribed.
  let chosenFile = "";
  const currentTitle = () => {
    if ($("#imagesMode")?.getAttribute("aria-pressed") === "true" && $("#imageView")?.getAttribute("src")) return chosenFile || "Picture";
    const source = state.sources?.find((s) => s.id === state.currentSourceId);
    if (source) return source.title || source.url || "This video";
    return chosenFile || "Sample lesson";
  };
  const key = (k) => doc.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

  function render() {
    buildSettingsCards();
    syncSettingsCards();
    const view = currentView();
    root.dataset.phoneView = view;
    const screen = root.dataset.phoneScreen;
    const inLibrary = view === "study" && (screen === "library" || (screen === "player" && lastHome === "library"));
    const onTab = view === "study" ? (inLibrary ? "library" : "study") : view;
    for (const tab of nav.children) {
      tab.classList.toggle("on", tab.dataset.tab === onTab);
      if (tab.dataset.tab !== "add") tab.toggleAttribute("aria-current", tab.dataset.tab === onTab);
    }
    title.textContent = view === "cards" ? "Cards" : view === "settings" ? "Settings" : inLibrary ? "Library" : "Stele";
    const ready = (state.sources || []).filter((s) => s.status === "ready").length;
    const dueNow = Number($("#reviewDue")?.textContent) || 0;
    const studying = LANGUAGES.find((l) => l.code === discover.study)?.name || "";
    titleSub.textContent =
      view === "cards" ? (dueNow ? `${dueNow} to review` : studyCards().length ? "All caught up" : "No cards yet") : view === "settings" ? "" : inLibrary ? (ready ? `${ready} video${ready === 1 ? "" : "s"}` : "Your videos") : studying ? `Learning ${studying}` : "";
    discover.refresh();
    pictureText.sync();
    stageBack.innerHTML = `${ICONS.home}<span></span>`;
    stageBack.querySelector("span").textContent = currentTitle();
    const lines = state.subtitles?.length || 0;
    resume.innerHTML = "";
    resume.append(
      el(doc, "span", { class: "phone-reel-play", "aria-hidden": "true" }, "▶"),
      el(doc, "span", { class: "phone-reel-text" }, el(doc, "b", {}, currentTitle()), el(doc, "small", {}, `Continue · ${lines} lines`)),
    );
    resume.hidden = !lines;
    paintThumbs();
    syncScript();
    translation.sync();
    syncReading();
    empty.hidden = Boolean($("#videoList") && !$("#videoList").hidden);
    const count = Number($("#reviewDue")?.textContent) || 0;
    const shown = count > 99 ? "99+" : String(count);
    if (badge.textContent !== shown) {
      badge.textContent = shown;
      bounce(badge);
    }
    badge.hidden = !count;
    nav.querySelector(".phone-tab-cards").setAttribute("aria-label", count ? `Cards, ${count} due` : "Cards");
    const from = $("#translateFrom");
    const to = $("#translateTo");
    const name = (select) => select?.selectedOptions?.[0]?.textContent?.trim() || "";
    const fromName = !from?.value || /^detect/i.test(name(from)) ? "Auto" : name(from);
    langs.textContent = to ? `${fromName} → ${name(to) || "English"}` : "";
    showHint();
  }

  // ── Moving between screens: the page turns over like a flashcard, away
  // from the side the new one lies on (Home, Cards, Settings left to right;
  // a video in front of Home). Instant where the browser has no view
  // transitions or the phone asks for less motion.
  const ORDER = { study: 0, cards: 1, settings: 2 };
  // Home and Library are two screens of one view: Library lies right of Home.
  const SCREEN_ORDER = { discover: 0, library: 1 };
  const calm = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  function animate(direction, change) {
    if (!doc.startViewTransition || calm()) return change();
    root.dataset.phoneMotion = direction;
    const moving = doc.startViewTransition(change);
    // A second tap before the slide ends skips the first: not an error.
    moving.ready.catch(() => {});
    moving.finished.catch(() => {});
  }
  function go(view, change, motion) {
    const from = currentView();
    const run = () => {
      change?.();
      $(`.nav-tab[data-view="${view}"]`)?.click();
      render();
    };
    if (from === view) return run();
    animate(motion || ((ORDER[view] ?? 0) > (ORDER[from] ?? 0) ? "forward" : "back"), run);
  }
  function setScreen(screen) {
    const from = root.dataset.phoneScreen;
    if (from === screen) return render();
    const motion =
      screen === "player" ? "forward" : from === "player" ? "home" : (SCREEN_ORDER[screen] ?? 0) > (SCREEN_ORDER[from] ?? 0) ? "forward" : "back";
    animate(motion, () => showScreen(screen));
  }

  function showScreen(screen) {
    if (root.dataset.phoneScreen !== screen) {
      root.dataset.phoneScreen = screen;
      if (screen !== "player") {
        lastHome = screen;
        video?.pause?.();
      }
      globalThis.scrollTo?.(0, 0);
    }
    render();
  }
  // Home or Library, from wherever the reader is.
  function goHome(screen, motion) {
    if (currentView() === "study") return setScreen(screen);
    go("study", () => showScreen(screen), motion);
  }

  function setLangs(open) {
    root.dataset.phoneLangs = open ? "open" : "";
    langs.setAttribute("aria-expanded", String(open));
  }

  // A menu opened near the bottom (a card's ⋯) comes up into view, clear of
  // the bottom bar, rather than opening under it.
  doc.addEventListener("toggle", (event) => {
    const menu = event.target;
    if (!menu.open || !menu.matches?.(".overflow-menu")) return;
    const list = menu.querySelector(".overflow-list");
    if (!list) return;
    menu.classList.remove("phone-up");
    list.scrollIntoView?.({ block: "nearest" });
    // At the end of the page there's nothing left to scroll: open upwards.
    const bar = nav.getBoundingClientRect().top;
    if (list.getBoundingClientRect().bottom > bar - 8) menu.classList.add("phone-up");
  }, true);

  // A keyboard's Tab brings focus rings back (phone.css hides them for taps).
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Tab") root.dataset.keys = "on";
  });
  doc.addEventListener("pointerdown", () => delete root.dataset.keys, true);

  // ── Bars.
  back.addEventListener("click", () => goHome(lastHome, "home"));
  langs.addEventListener("click", () => setLangs(root.dataset.phoneLangs !== "open"));
  resume.addEventListener("click", () => setScreen("player"));
  nav.addEventListener("click", (event) => {
    const button = event.target.closest(".phone-tab");
    const tab = button?.dataset.tab;
    if (!tab) return;
    bounce(button);
    if (tab === "add") return openAdd();
    if (tab === "study") {
      if (currentView() === "study" && root.dataset.phoneScreen === "discover") return globalThis.scrollTo?.({ top: 0, behavior: calm() ? "auto" : "smooth" });
      return goHome("discover");
    }
    if (tab === "library") return goHome("library");
    go(tab);
  });

  // ── The ＋ sheet.
  const imagesOn = () => $("#imagesMode")?.getAttribute("aria-pressed") === "true";
  const videoLayout = () => imagesOn() && $("#videoMode")?.click();
  function openAdd() {
    sheetNote.hidden = true;
    // Paste needs the clipboard API (and a secure page); without it the
    // choice would only ever fail.
    addButtons.paste.hidden = !globalThis.navigator?.clipboard?.read;
    addButtons.link.classList.toggle("phone-add-off", root.dataset.linked !== "yes");
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add("open"));
    addButtons.file.focus({ preventScroll: true });
  }
  function closeAdd() {
    if (sheet.hidden) return false;
    sheet.classList.remove("open");
    sheet.hidden = true;
    return true;
  }
  const say = (text) => {
    sheetNote.textContent = text;
    sheetNote.hidden = false;
  };
  // A picture from anywhere goes in through the image input, as if chosen
  // there: the app's readImage takes it from the change.
  function readPicture(file) {
    const input = $("#imageInput");
    if (!file || !input) return;
    try {
      const files = new DataTransfer();
      files.items.add(file);
      input.files = files.files;
    } catch {
      return;
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  sheet.addEventListener("click", async (event) => {
    if (event.target === sheet || event.target === sheetCancel) return closeAdd();
    const choice = event.target.closest(".phone-add-choice")?.dataset.add;
    if (!choice) return;
    if (choice === "file") {
      closeAdd();
      videoLayout();
      return $("#videoBrowse")?.click();
    }
    if (choice === "link") {
      if (root.dataset.linked !== "yes") {
        say("Links are downloaded by Stele on your computer. On the computer, tap 📱 → Phone edition and scan the code, then come back here.");
        const linkUp = el(doc, "button", { type: "button", class: "phone-add-go" }, "Settings → Your computer");
        linkUp.addEventListener("click", () => {
          closeAdd();
          openSettingsPage("computer");
        });
        sheetNote.append(" ", linkUp);
        return;
      }
      closeAdd();
      videoLayout();
      goHome("library", "home");
      const box = $("#sourceUrl");
      // A link already copied goes straight in.
      const copied = await globalThis.navigator?.clipboard?.readText?.().catch(() => "");
      if (box && !box.value && /^\s*https?:\/\//i.test(copied || "")) box.value = copied.trim();
      box?.scrollIntoView?.({ block: "center" });
      box?.focus();
      return;
    }
    if (choice === "picture") {
      closeAdd();
      return $("#imageInput")?.click();
    }
    if (choice === "photo") {
      closeAdd();
      return camera.click();
    }
    if (choice === "paste") {
      let picture = null;
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((t) => t.startsWith("image/"));
          if (type) {
            const blob = await item.getType(type);
            picture = new File([blob], "Pasted picture", { type });
            break;
          }
        }
      } catch {
        return say("Stele wasn't allowed to look at the clipboard. Allow it when asked, or save the picture and choose it from your gallery.");
      }
      if (!picture) return say("There's no picture on the clipboard. Copy one first, or choose one from your gallery.");
      closeAdd();
      return readPicture(picture);
    }
  });
  camera.addEventListener("change", () => {
    const file = camera.files?.[0];
    camera.value = "";
    if (file) readPicture(new File([file], "Photo", { type: file.type || "image/jpeg" }));
  });
  // Chosen from the gallery: the app reads it; the player shows it.
  $("#imageInput")?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    chosenFile = file.name || "Picture";
    lastHome = "library";
    setScreen("player");
  });
  // ── What Home's "Learn" does (discover.mjs).
  // A recording downloaded to the phone goes in as a chosen file would, and
  // is sent straight to be transcribed (Groq's key is asked for first when
  // there's none).
  function learnFile(file) {
    const input = $("#videoInput");
    if (!input) return;
    videoLayout();
    try {
      const files = new DataTransfer();
      files.items.add(file);
      input.files = files.files;
    } catch {
      return;
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
    $("#transcribeFile")?.click();
  }
  // A YouTube video, through the linked computer: the link box's own path.
  function importLink(url) {
    videoLayout();
    goHome("library");
    const box = $("#sourceUrl");
    if (!box) return;
    box.value = url;
    $("#queueUrl")?.click();
  }
  // Something already in the Library: open it, or show it importing.
  function openSource(source) {
    goHome("library");
    const row = doc.querySelector(`#videoList .video-row[data-id="${CSS.escape(source.id)}"]`);
    if (source.status === "ready" && row) return row.click();
    row?.scrollIntoView?.({ block: "center" });
  }
  function openSettingsPage(id) {
    go("settings", null);
    requestAnimationFrame(() => {
      const items = [...doc.querySelectorAll("#settingsWheel .wheel-item")];
      const index = items.findIndex((item) => item.getAttribute("data-id") === id);
      if (index >= 0) turnSettings(index);
    });
  }
  // Pictures and videos share the player: the layout follows what's in it.
  // A recording with no picture is "audio", nothing loaded at all "none":
  // either way the transcript has the screen to itself.
  function syncMedia() {
    const src = video?.currentSrc || video?.getAttribute("src");
    const blank = video && video.readyState >= 1 && !video.videoWidth && !video.videoHeight;
    root.dataset.phoneMedia = imagesOn() ? "picture" : !src ? "none" : blank ? "audio" : "video";
    syncAudio();
    pictureText?.sync();
  }
  const clock = (t) => {
    const s = Math.max(0, Math.floor(Number(t) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };
  function syncAudio() {
    const playing = Boolean(video && !video.paused);
    audioPlay.innerHTML = playing ? ICONS.pause : ICONS.play;
    audioPlay.setAttribute("aria-label", playing ? "Pause" : "Play");
    audioAt.textContent = clock(video?.currentTime);
    audioLength.textContent = clock(video?.duration);
  }
  audioPlay.addEventListener("click", () => key(" "));
  for (const type of ["loadedmetadata", "emptied", "play", "pause", "durationchange"]) video?.addEventListener(type, syncMedia);
  video?.addEventListener("timeupdate", syncAudio);
  const imagesButton = $("#imagesMode");
  if (imagesButton) new MutationObserver(syncMedia).observe(imagesButton, { attributes: true, attributeFilter: ["aria-pressed"] });
  syncMedia();
  // A video starting to load means the picture is done with.
  video?.addEventListener("loadstart", videoLayout);

  // ── Player.
  stageBack.addEventListener("click", () => setScreen(lastHome));
  side.addEventListener("click", (event) => {
    const action = event.target.closest(".phone-side-button")?.dataset.side;
    // Once from the start of the line. The computer's R loops the line until
    // pressed again, which on a phone, with no sign it was on, read as the
    // transcript getting stuck.
    if (action === "replay" && video) {
      const line = state.subtitles?.[state.activeIndex];
      if (line && Number.isFinite(line.start)) video.currentTime = line.start;
      video.play()?.catch?.(() => {});
    }
    if (action === "save") $("#saveLine")?.click();
    if (action === "words") $("#newWordCount")?.click();
    if ((action === "slow" || action === "fast") && video) {
      video.playbackRate = stepSpeed(video.playbackRate, action === "slow" ? -1 : 1);
      showSpeed();
    }
    if (action === "pinyin") {
      const off = root.dataset.phonePinyin !== "off";
      root.dataset.phonePinyin = off ? "off" : "";
      sideButtons.pinyin.classList.toggle("on", !off);
    }
  });
  sideButtons.pinyin.classList.add("on");
  // The button that took the speed away from normal shows it: Slow ".5×",
  // Fast "1.5×" or "2×"; at normal both read their names.
  function showSpeed() {
    const rate = video?.playbackRate || 1;
    for (const [name, on] of [["slow", rate < 1], ["fast", rate > 1]]) {
      const button = sideButtons[name];
      button.classList.toggle("on", on);
      button.querySelector("span").textContent = on ? speedLabel(rate) : button.dataset.label;
      button.setAttribute("aria-label", on ? `${button.dataset.label}: ${speedLabel(rate)} speed` : `${button.dataset.label}er`);
    }
    sideButtons.slow.disabled = rate <= SPEEDS[0];
    sideButtons.fast.disabled = rate >= SPEEDS.at(-1);
  }
  video?.addEventListener("ratechange", showSpeed);
  showSpeed();

  // 简 / 繁 mirrors the app's own switch, which hides itself for a
  // transcript that isn't Chinese.
  const zh = $("#zhScriptToggle");
  function syncScript() {
    scriptToggle.hidden = !zh || zh.hidden;
    const simp = $("#zhSimp")?.classList.contains("active");
    scriptToggle.dataset.showing = simp ? "simp" : "trad";
    scriptToggle.setAttribute("aria-label", zh?.getAttribute("aria-label") || "Simplified or Traditional");
  }
  scriptToggle.addEventListener("click", () => {
    zh?.click();
    syncScript();
  });
  if (zh) observer0(zh, syncScript);

  // Pinyin is for a transcript that has a reading over it: a Spanish or
  // German one has none, and the button would do nothing.
  function syncReading() {
    const reading = (state.subtitles || []).some((line) => Array.isArray(line.tokens) && line.tokens.some((t) => t?.[1]));
    sideButtons.pinyin.hidden = !reading && !doc.querySelector("#transcript rt");
  }

  // ── The transcript under the picture scrolls. Scrolling it is reading:
  // ui.mjs stops following and pauses (watchTranscriptScroll), and the line
  // at the top of the box — where the spoken line sits — is marked. Pressing
  // play then starts from that line rather than dragging the reader back.
  const transcriptBox = $("#transcript");
  let aiming = false;
  const aimLine = () => {
    if (!transcriptBox) return null;
    const top = transcriptBox.getBoundingClientRect().top + 12;
    for (const line of transcriptBox.querySelectorAll(".line")) {
      const box = line.getBoundingClientRect();
      // The first line at least half in view.
      if (box.bottom - box.height / 2 > top) return line;
    }
    return null;
  };
  const markAim = () => {
    const line = aiming ? aimLine() : null;
    for (const old of transcriptBox.querySelectorAll(".line.phone-aim")) if (old !== line) old.classList.remove("phone-aim");
    line?.classList.add("phone-aim");
  };
  const startAiming = () => {
    if (root.dataset.phoneScreen !== "player") return;
    aiming = true;
    requestAnimationFrame(markAim);
  };
  transcriptBox?.addEventListener("touchmove", startAiming, { passive: true });
  transcriptBox?.addEventListener("wheel", startAiming, { passive: true });
  transcriptBox?.addEventListener("scroll", () => aiming && markAim(), { passive: true });
  // A line or word tapped is a place chosen: no aim to keep.
  transcriptBox?.addEventListener("click", () => {
    aiming = false;
    markAim();
  });
  // However playback starts, the mark has done its job.
  video?.addEventListener("play", () => {
    aiming = false;
    markAim();
  });
  if (video) {
    const play = video.play.bind(video);
    video.play = function () {
      if (aiming) {
        const line = aimLine();
        const cue = line && state.subtitles?.[Number(line.dataset.index)];
        aiming = false;
        markAim();
        if (cue && Number.isFinite(cue.start) && line !== transcriptBox.querySelector(".line.active")) video.currentTime = cue.start;
      }
      return play();
    };
  }
  video?.addEventListener("timeupdate", () => {
    const done = video.duration ? (video.currentTime / video.duration) * 100 : 0;
    bar.firstChild.style.width = `${done}%`;
  });
  function showHint() {
    hint.hidden = !(root.dataset.phoneScreen === "player" && video?.paused && video?.currentSrc);
  }
  video?.addEventListener("play", showHint);
  video?.addEventListener("pause", showHint);
  video?.addEventListener("loadeddata", showHint);
  bar.addEventListener("click", (event) => {
    if (!video?.duration) return;
    const box = bar.getBoundingClientRect();
    video.currentTime = ((event.clientX - box.left) / box.width) * video.duration;
  });

  // A tap on the picture plays or pauses; a swipe up is the next line, down
  // the one before. The transcript scrolls by itself, and a tap there is the
  // word's or the line's.
  let start = null;
  const surface = (target) =>
    root.dataset.phoneScreen === "player" &&
    currentView() === "study" &&
    target.closest?.(".media-pane") &&
    !target.closest(".phone-side, .phone-stage-top, .phone-progress, .word, button, input, .word-bubble");
  doc.addEventListener("pointerdown", (event) => {
    start = surface(event.target) ? { x: event.clientX, y: event.clientY, t: Date.now(), target: event.target } : null;
  });
  doc.addEventListener("pointerup", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const tapped = Math.abs(dx) < 12 && Math.abs(dy) < 12 && Date.now() - start.t < 400;
    if (Math.abs(dy) > 50 && Math.abs(dy) > Math.abs(dx)) key(dy < 0 ? "ArrowRight" : "ArrowLeft");
    else if (tapped && start.target.closest(".media-pane") && root.dataset.phoneMedia !== "picture") key(" ");
    start = null;
  });

  // ── Reviews: swipe the card left for Forgot, right for Got it; tap to turn it.
  const card = $("#reviewCard");
  let swipe = null;
  const visible = (sel) => {
    const b = $(sel);
    return b && !b.hidden && b.getClientRects().length > 0 ? b : null;
  };
  card?.addEventListener("pointerdown", (event) => {
    swipe = event.target.closest("button, a, input") ? null : { x: event.clientX, y: event.clientY };
  });
  card?.addEventListener("pointerup", (event) => {
    if (!swipe) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) {
      const grade = visible(dx < 0 ? ".grade-again" : ".grade-good");
      if (grade) {
        card.classList.add(dx < 0 ? "phone-swiped-left" : "phone-swiped-right");
        setTimeout(() => card.classList.remove("phone-swiped-left", "phone-swiped-right"), 250);
        grade.click();
      }
    } else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      visible("#flipCard")?.click();
    }
  });

  // A video opened from the list, a file chosen, or the Open in a finished
  // import's toast: each loads the player within moments of a tap.
  let lastTap = -Infinity;
  doc.addEventListener("pointerdown", () => (lastTap = Date.now()), true);
  video?.addEventListener("loadstart", () => {
    if (Date.now() - lastTap < 4000) setScreen("player");
  });
  $("#videoInput")?.addEventListener("change", (event) => {
    chosenFile = event.target.files?.[0]?.name || "";
    lastHome = "library";
    setScreen("player");
  });
  $("#videoList")?.addEventListener("click", (event) => {
    const row = event.target.closest(".video-row.video-ready");
    if (row && !event.target.closest(".video-action, .video-select")) {
      chosenFile = "";
      setScreen("player");
    }
  });

  // ── Settings: a card per page instead of the drum, and the page turns
  // over to the one chosen. The drum stays, hidden, and still does the
  // choosing, so the page and the saved choice work as on a computer.
  let settingsCards = null;
  function buildSettingsCards() {
    const items = [...doc.querySelectorAll("#settingsWheel .wheel-item")];
    const wheel = $(".settings-wheel");
    if (settingsCards || !items.length || !wheel) return;
    settingsCards = el(doc, "div", { class: "phone-settings-cards", role: "tablist", "aria-label": "Settings pages" });
    settingsCards.style.setProperty("--cards", String(items.length));
    items.forEach((item, index) => {
      const id = item.getAttribute("data-id") || "";
      const card = el(doc, "button", { type: "button", class: "phone-settings-card", role: "tab", "data-index": String(index) });
      card.innerHTML = ICONS[id] || "";
      card.append(el(doc, "span", {}, item.textContent.trim()));
      card.addEventListener("click", () => turnSettings(index));
      settingsCards.append(card);
    });
    wheel.after(settingsCards);
    syncSettingsCards();
    for (const item of items) observer.observe(item, { attributes: true, attributeFilter: ["aria-selected"] });
  }
  function syncSettingsCards() {
    const items = [...doc.querySelectorAll("#settingsWheel .wheel-item")];
    for (const card of settingsCards?.children || []) {
      const on = items[Number(card.dataset.index)]?.getAttribute("aria-selected") === "true";
      card.classList.toggle("on", on);
      card.setAttribute("aria-selected", String(on));
    }
  }
  let turning = false;
  async function turnSettings(index) {
    const items = [...doc.querySelectorAll("#settingsWheel .wheel-item")];
    const from = items.findIndex((item) => item.getAttribute("aria-selected") === "true");
    if (turning || index === from || !items[index]) return;
    const page = () => $(".settings-page.active");
    const dir = index > from ? 1 : -1;
    if (calm() || !page()?.animate) return items[index].click();
    turning = true;
    try {
      await page().animate(FLIP_OUT(dir), { duration: 230, easing: "cubic-bezier(.5,0,1,.6)" }).finished;
      items[index].click();
      await page()?.animate(FLIP_IN(dir), { duration: 420, easing: "cubic-bezier(.2,.7,.3,1)" }).finished;
    } finally {
      turning = false;
    }
  }

  // ── Notes ("… is ready. Open?") slide away with a finger, either side.
  let fling = null;
  doc.addEventListener("pointerdown", (event) => {
    const toast = event.target.closest?.(".toast");
    fling = toast && !event.target.closest("button") ? { toast, x: event.clientX, y: event.clientY, id: event.pointerId } : null;
  });
  doc.addEventListener("pointermove", (event) => {
    if (!fling || event.pointerId !== fling.id) return;
    const dx = event.clientX - fling.x;
    fling.toast.style.transition = "none";
    fling.toast.style.transform = `translateX(${dx}px)`;
    fling.toast.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260));
  });
  const settle = (event) => {
    if (!fling || event.pointerId !== fling.id) return;
    const { toast } = fling;
    const dx = event.clientX - fling.x;
    fling = null;
    toast.style.transition = "transform .22s ease, opacity .22s ease";
    if (Math.abs(dx) > 70 && event.type === "pointerup") {
      toast.style.transform = `translateX(${Math.sign(dx) * 120}%)`;
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 220);
    } else {
      toast.style.transform = "";
      toast.style.opacity = "";
    }
  };
  doc.addEventListener("pointerup", settle);
  doc.addEventListener("pointercancel", settle);

  // ── Pictures on Home (thumbs.mjs).
  const thumbs = createThumbs();
  let forgotten = false;
  function paintThumbs() {
    const sources = state.sources || [];
    const paint = (node, source) => {
      if (!node || !source) return;
      const show = (url) => {
        if (!url) return;
        node.style.setProperty("--thumb", `url("${url}")`);
        node.classList.add("has-thumb");
      };
      const known = thumbs.cached(source.libraryId);
      if (known !== undefined) return show(known);
      thumbs.thumbFor(source).then(show);
    };
    for (const row of doc.querySelectorAll("#videoList .video-row.video-ready")) {
      paint(row, sources.find((s) => s.id === row.dataset.id));
    }
    const current = sources.find((s) => s.id === state.currentSourceId && s.status === "ready");
    const picture = imagesOn() && $("#imageView")?.getAttribute("src");
    if (picture) {
      resume.style.setProperty("--thumb", `url("${picture}")`);
      resume.classList.add("has-thumb");
    } else if (current) paint(resume, current);
    else {
      resume.classList.remove("has-thumb");
      resume.style.removeProperty("--thumb");
    }
    if (!forgotten && sources.length) {
      forgotten = true;
      thumbs.forgetExcept(sources.map((s) => s.libraryId).filter(Boolean));
    }
  }

  // Keep the names and tabs right as the app changes underneath.
  for (const id of ["#translateFrom", "#translateTo"]) $(id)?.addEventListener("change", render);
  const observer = new MutationObserver(render);
  function observer0(node, fn) {
    new MutationObserver(fn).observe(node, { attributes: true, subtree: true, attributeFilter: ["hidden", "class", "aria-label"] });
  }
  for (const tab of doc.querySelectorAll(".nav-tab")) observer.observe(tab, { attributes: true, attributeFilter: ["class"] });
  observer.observe(root, { attributes: true, attributeFilter: ["data-view"] });
  const list = $("#videoList");
  if (list) observer.observe(list, { childList: true, attributes: true, attributeFilter: ["hidden"] });
  const transcript = $("#transcript");
  if (transcript) observer.observe(transcript, { childList: true });
  const dueCount = $("#reviewDue");
  if (dueCount) observer.observe(dueCount, { childList: true, characterData: true, subtree: true });
  render();

  // The Android back button (android.js) comes here once nothing is open.
  globalThis.stelePhoneBack = () => {
    if (closeAdd()) return true;
    if (discover.back()) return true;
    if (translation.close()) return true;
    if (root.dataset.phoneLangs === "open") return setLangs(false), true;
    if (currentView() === "study" && root.dataset.phoneScreen === "player") return setScreen(lastHome), true;
    if (currentView() === "study" && root.dataset.phoneScreen === "library") return setScreen("discover"), true;
    if (currentView() !== "study") return goHome(lastHome, "home"), true;
    return false;
  };
  return { setScreen, render };
}

function readSavedStudy() {
  try {
    return globalThis.localStorage?.getItem(STUDY_KEY) || "";
  } catch {
    return "";
  }
}

// Replays a little pop: the class comes off, a reflow, and it goes back on.
function bounce(node) {
  node.classList.remove("phone-pop");
  void node.offsetWidth;
  node.classList.add("phone-pop");
}

function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(child);
  return node;
}
