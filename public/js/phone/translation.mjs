// The player's language button: what the transcript is in and what it's
// translated into, each written in its own script ("ES → EN", "中 → EN",
// "FR → 中"). A tap opens a sheet that translates the video into another
// language, shows or hides the translation, and, whenever Chinese is on
// screen (the transcript or its translation), switches 简体 / 繁體.
//
// Nothing here translates by itself: a choice sets the page's own
// #translateTo and presses #translateButton, which for a saved video is
// Update (translate.mjs), so the new translation is kept with the video.

import { STUDY_THEMES } from "./discover.mjs";
import { state } from "../state.mjs";

// Short tags, as the button shows them. Chinese, Japanese and Korean are
// read as their own character; Latin-script languages by their code.
const OWN_TAG = { zh: "中", ja: "日", ko: "한" };
export function languageTag(code) {
  const base = String(code || "").split("-")[0].toLowerCase();
  if (!base || base === "auto") return "…";
  return OWN_TAG[base] || base.toUpperCase();
}

// A language's name in that language: 中文, Español, Deutsch.
export function nativeName(code, english = "") {
  const known = STUDY_THEMES[code]?.native;
  if (known) return known;
  try {
    const own = new Intl.DisplayNames([code], { type: "language" }).of(code);
    if (own && own !== code) return own.charAt(0).toLocaleUpperCase(code) + own.slice(1);
  } catch {
    // An engine without Intl.DisplayNames, or a code it doesn't know.
  }
  return english || code;
}

// What the transcript can be translated into: every language but its own.
export function targetsFor(languages, from) {
  return languages.filter((l) => l.code !== from);
}

export function pairLabel(from, to) {
  return `${languageTag(from)} → ${languageTag(to)}`;
}

function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) if (child != null) node.append(child);
  return node;
}

// hooks: languages (the offered list), say(text) for a short note.
export function setupTranslation(doc, root, { languages }) {
  const $ = (s) => doc.querySelector(s);
  const pill = el(doc, "button", { id: "phoneSubs", class: "phone-pill phone-lang-pill", type: "button", "aria-haspopup": "dialog" });
  const sheet = el(doc, "div", { id: "phoneTranslate", class: "phone-add phone-translate", role: "dialog", "aria-modal": "true", "aria-label": "Translation", hidden: "" });
  const panel = el(doc, "div", { class: "phone-add-panel" });
  const heading = el(doc, "h2", {}, "Translation");
  const showRow = el(doc, "label", { class: "pt-show" });
  const showBox = el(doc, "input", { type: "checkbox", role: "switch" });
  showRow.append(el(doc, "span", {}, "Show the translation"), showBox);
  const script = el(doc, "div", { class: "pt-script", role: "group", "aria-label": "Chinese characters" });
  const simp = el(doc, "button", { type: "button", "data-script": "simp", lang: "zh-Hans" }, "简体");
  const trad = el(doc, "button", { type: "button", "data-script": "trad", lang: "zh-Hant" }, "繁體");
  script.append(el(doc, "span", {}, "Chinese characters"), el(doc, "span", { class: "pt-seg" }, simp, trad));
  const listTitle = el(doc, "h3", { class: "pt-into" }, "Translate into");
  const list = el(doc, "div", { class: "pd-lang-list", role: "listbox", "aria-label": "Translate into" });
  const status = el(doc, "p", { class: "pt-status", role: "status", "aria-live": "polite" });
  const cancel = el(doc, "button", { type: "button", class: "phone-add-cancel" }, "Done");
  panel.append(el(doc, "span", { class: "phone-add-grip", "aria-hidden": "true" }), heading, showRow, script, listTitle, list, status, cancel);
  sheet.append(panel);
  doc.body.append(sheet);

  // The bar's From, or, while it still says "Detect" (a file just
  // transcribed), the language the transcript was heard in.
  const from = () => {
    const select = $("#translateFrom");
    if (select && select.value && select.value !== "auto") return select.value;
    const heard = state.subtitles?.length ? state.learningLang : "";
    return languages.some((l) => l.code === heard) ? heard : "";
  };
  const to = () => $("#translateTo")?.value || "en";
  const showing = () => root.dataset.phoneTranslation !== "off";
  const zhToggle = () => $("#zhScriptToggle");
  const chineseOnScreen = () => Boolean(zhToggle() && !zhToggle().hidden);
  const scriptShown = () => ($("#zhSimp")?.classList.contains("active") ? "simp" : "trad");
  const busy = () => Boolean($("#translateButton")?.disabled);
  let asked = "";

  function renderList() {
    list.innerHTML = "";
    const source = from();
    for (const lang of targetsFor(languages, source)) {
      const on = lang.code === to();
      const row = el(doc, "button", { type: "button", role: "option", class: "pt-lang", "data-lang": lang.code, "aria-selected": String(on) });
      row.append(
        el(doc, "span", { class: "pt-tag", "aria-hidden": "true" }, languageTag(lang.code)),
        el(doc, "span", { class: "pd-lang-text" }, el(doc, "b", { lang: lang.code }, nativeName(lang.code, lang.name)), nativeName(lang.code, lang.name) === lang.name ? null : el(doc, "small", {}, lang.name)),
        el(doc, "span", { class: "pd-lang-check", "aria-hidden": "true" }, asked === lang.code && busy() ? "…" : on ? "✓" : ""),
      );
      row.addEventListener("click", () => choose(lang.code));
      list.append(row);
    }
  }

  function sync() {
    pill.textContent = pairLabel(from(), to());
    pill.setAttribute("aria-label", `Translation: ${nativeName(from()) || "this video"} into ${nativeName(to())}`);
    pill.classList.toggle("off", !showing());
    showBox.checked = showing();
    script.hidden = !chineseOnScreen();
    simp.setAttribute("aria-pressed", String(scriptShown() === "simp"));
    trad.setAttribute("aria-pressed", String(scriptShown() === "trad"));
    if (!sheet.hidden) renderList();
  }

  function choose(code) {
    // Turning it back on is part of asking for a translation.
    root.dataset.phoneTranslation = "";
    const select = $("#translateTo");
    if (!select || busy()) return sync();
    if (select.value === code && hasTranslation()) return sync();
    // Translated from the video's own language, so a saved video is
    // updated and keeps it (translate.mjs), rather than guessed again.
    const source = $("#translateFrom");
    if (source && from() && source.value !== from()) source.value = from();
    select.value = code;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    asked = code;
    $("#translateButton")?.click();
    sync();
  }
  const hasTranslation = () => Boolean(doc.querySelector("#transcript .translation:not(:empty)"));

  function open() {
    status.textContent = "";
    sheet.hidden = false;
    renderList();
    sync();
    requestAnimationFrame(() => sheet.classList.add("open"));
  }
  function close() {
    if (sheet.hidden) return false;
    sheet.classList.remove("open");
    sheet.hidden = true;
    return true;
  }

  pill.addEventListener("click", open);
  showBox.addEventListener("change", () => {
    root.dataset.phoneTranslation = showBox.checked ? "" : "off";
    sync();
  });
  for (const button of [simp, trad]) {
    button.addEventListener("click", () => {
      if (button.dataset.script !== scriptShown()) zhToggle()?.click();
      // The app's toggle repaints on its own; read it back after.
      requestAnimationFrame(sync);
    });
  }
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet || event.target === cancel) close();
  });

  // The page's translate status, mirrored while the sheet is open, and the
  // button re-enabling is the end of a translation.
  const translateStatus = $("#translateStatus");
  const watch = (node, options) => node && new MutationObserver(() => {
    if (node === translateStatus && asked) status.textContent = translateStatus.textContent;
    if (asked && !busy() && node !== translateStatus) asked = "";
    sync();
  }).observe(node, options);
  watch(translateStatus, { childList: true, characterData: true, subtree: true });
  watch($("#translateButton"), { attributes: true, attributeFilter: ["disabled"] });
  watch(zhToggle(), { attributes: true, attributeFilter: ["hidden"] });
  watch($("#zhSimp"), { attributes: true, attributeFilter: ["class"] });
  for (const id of ["#translateFrom", "#translateTo"]) $(id)?.addEventListener("change", sync);

  sync();
  return { pill, sync, close, sheet };
}
