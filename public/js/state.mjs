import { loadJson } from "./util.mjs";
import {
  builtinDecks,
  builtinTemplates,
  migrateCards,
  childDecks,
  subtreeIds,
  DEFAULT_DECK_ID,
  BUILTIN_TEMPLATE_IDS,
  cardLanguage,
} from "./carddata.mjs";
import { migrateSchedules } from "./scheduler.mjs";

export const STORAGE_KEYS = {
  cards: "stele.cards",
  decks: "stele.decks",
  templates: "stele.templates",
  defaultTemplate: "stele.defaultTemplate",
  lastDeck: "stele.lastDeck",
  dailyStats: "stele.dailyStats",
  sources: "stele.sources",
  knownWords: "stele.knownWords",
  theme: "stele.theme",
  accent: "stele.accent",
  // The accent *resolved to a colour*, cached so the pre-paint script in
  // index.html can apply it without knowing the palette (see applyAccent).
  accentColor: "stele.accentColor",
  // "off" hides pinyin tone colours; anything else shows them.
  toneColours: "stele.toneColours",
  settingsPage: "stele.settingsPage",
  zhScript: "stele.zhScript",
  session: "stele.session",
  view: "stele.view",
  selectedDeck: "stele.selectedDeck",
  cardSearch: "stele.cardSearch",
  transcriptSearch: "stele.transcriptSearch",
  translateTo: "stele.translateTo",
  backupEnabled: "stele.backupEnabled",
  backupInterval: "stele.backupInterval",
  // The video column's share of the Study page (splitter.mjs).
  split: "stele.split",
};

// Everything this app stores about you lives under this prefix, in this
// browser. Used to total up usage for the data panel — you can't be in control
// of storage you can't see.
export const STORAGE_PREFIX = "stele.";

// Per-deck daily caps (used when a deck doesn't set its own).
export const DEFAULT_NEW_PER_DAY = 20;
export const DEFAULT_REVIEWS_PER_DAY = 200;

// Tests import this module under Node, where localStorage doesn't exist.
function loadString(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

// A failed write used to pass in silence: the session kept working and the
// loss only showed up on the next reload. It still can't throw — a half-saved
// session is worse than an unsaved one — but it now reports, once, so the
// warning arrives while the data is still in memory and exportable.
// main.mjs supplies the reporter; state.mjs stays free of the DOM so the tests
// can import it under Node.
let _onStorageError = null;
let _storageErrorReported = false;
export function setStorageErrorHandler(handler) {
  _onStorageError = handler;
}
// Revision counter: bumped on every successful save so the backup scheduler
// can tell "nothing changed" from "changed but unsaved".
export let storageRevision = 0;

function storeString(key, value) {
  try {
    localStorage.setItem(key, value);
    storageRevision++;
  } catch (error) {
    if (_storageErrorReported) return;
    _storageErrorReported = true;
    // Reporting must never take the app down with it.
    try {
      _onStorageError?.(error);
    } catch {
      // no reporter, or it threw — nothing more we can do here
    }
  }
}

// Built-in decks/templates are re-seeded canonically on every load; stored
// custom ones are kept as-is. This makes the seeds self-healing and keeps the
// undeletable built-ins from drifting.
//
// The stored *order* is preserved for everything, built-ins included — the deck
// sidebar is drag-reorderable, so a built-in must be able to sit below a custom
// deck. Only built-ins missing from storage (first run, or a newly added seed)
// are inserted, at the front in their canonical order.
function withBuiltins(stored, builtins) {
  const byId = new Map(builtins.map((builtin) => [builtin.id, builtin]));
  const seen = new Set();
  const ordered = [];
  for (const item of stored || []) {
    if (seen.has(item.id)) continue; // defensive: duplicate ids in storage
    seen.add(item.id);
    const builtin = byId.get(item.id);
    ordered.push(builtin ? { ...builtin } : { ...item, builtIn: false });
  }
  const missing = builtins.filter((builtin) => !seen.has(builtin.id));
  return [...missing, ...ordered];
}

export const state = {
  subtitles: [],
  // Whisper's per-word timings for the loaded video, flat and time-ordered
  // (#26). Empty whenever the transcript didn't come from Whisper — an
  // imported subtitle track, OCR'd captions — and the karaoke highlight falls
  // back to estimating from character counts.
  wordTimings: [],
  cards: [],
  decks: withBuiltins(loadJson(STORAGE_KEYS.decks, []), builtinDecks()),
  templates: withBuiltins(
    loadJson(STORAGE_KEYS.templates, []),
    builtinTemplates(),
  ),
  sources: loadJson(STORAGE_KEYS.sources, []),
  // Words the reader has said they already know. Dimmed in the transcript so
  // what's new in a video stands out. Stored as knownKey() gives them.
  knownWords: loadJson(STORAGE_KEYS.knownWords, []).filter(
    (word) => typeof word === "string" && word,
  ),
  activeIndex: 0,
  // Whether the transcript is currently showing the lines an image's own
  // interface contributed (clock, battery, "type a message"). Per-image, so
  // it isn't stored — a fresh screenshot starts folded.
  showChrome: false,
  showingBack: false,
  // Cards shown: one language's, or "" for all (see inCardLanguage).
  cardLanguage: "",
  learningLang: "zh",
  // Deck filter in the cards view: "all" or a deck id. Review draws from it.
  selectedDeckId: loadString(STORAGE_KEYS.selectedDeck, "all"),
  defaultTemplateId: loadString(
    STORAGE_KEYS.defaultTemplate,
    BUILTIN_TEMPLATE_IDS.default,
  ),
  lastDeckId: loadString(STORAGE_KEYS.lastDeck, DEFAULT_DECK_ID),
  // Tab open in the nav bar, so a reload lands you back where you were.
  lastView: loadString(STORAGE_KEYS.view, "study"),
  // …and the page the settings wheel was left on, for the same reason.
  settingsPage: loadString(STORAGE_KEYS.settingsPage, "appearance"),
  // Which Chinese script the transcript is *shown* in. Never changes what was
  // imported or recognised — only what is drawn. Empty means "as it came".
  zhScript: loadString(STORAGE_KEYS.zhScript, ""),
  cardSearch: loadString(STORAGE_KEYS.cardSearch, ""),
  // Study view: the transcript filter and the translate bar's target language.
  transcriptSearch: loadString(STORAGE_KEYS.transcriptSearch, ""),
  translateTo: loadString(STORAGE_KEYS.translateTo, "en"),
  // Source currently loaded into the player (id into state.sources), so new
  // cards can link back to the exact video moment they came from.
  currentSourceId: null,
  // Automatic disk snapshots (public/js/backup.mjs). On by default — the thing
  // it protects against is silent, so opting in would mean opting in after
  // losing something.
  backupEnabled: loadString(STORAGE_KEYS.backupEnabled, "1") !== "0",
  backupIntervalMin: Number(loadString(STORAGE_KEYS.backupInterval, "10")) || 10,
};

// One-shot legacy migrations: cards from before templates/decks get field
// lists, a deck, and a template; cards from before SM-2 get scheduling
// fields. Persisted immediately so each runs only once.
{
  const migrated = migrateCards(loadJson(STORAGE_KEYS.cards, []));
  const scheduled = migrateSchedules(migrated.cards);
  state.cards = scheduled.cards;
  if (migrated.changed || scheduled.changed) saveCards();
}

// Repair dangling references (deck deleted in another tab, cleared storage…).
if (!state.decks.some((deck) => deck.id === state.lastDeckId)) {
  state.lastDeckId = DEFAULT_DECK_ID;
}
if (!state.templates.some((tpl) => tpl.id === state.defaultTemplateId)) {
  state.defaultTemplateId = BUILTIN_TEMPLATE_IDS.default;
}
if (
  state.selectedDeckId !== "all" &&
  !state.decks.some((deck) => deck.id === state.selectedDeckId)
) {
  state.selectedDeckId = "all";
}

// Nesting repair: drop parent links that point at a missing deck, at the deck
// itself, or at a deck that is already a sub-deck. Decks nest one level, and
// the renderer trusts that — a file hand-edited (or written by a future
// version) can't be allowed to produce a cycle or a hidden deck.
{
  const byId = new Map(state.decks.map((deck) => [deck.id, deck]));
  for (const deck of state.decks) {
    if (!deck.parentId) continue;
    const parent = byId.get(deck.parentId);
    if (!parent || parent.id === deck.id || parent.parentId) deck.parentId = null;
  }
}

export function getDeck(deckId) {
  return state.decks.find((deck) => deck.id === deckId) || null;
}

export function deckName(deckId) {
  if (deckId === "all") return "All decks";
  return getDeck(deckId)?.name || "Default deck";
}

export function getTemplate(templateId) {
  return state.templates.find((tpl) => tpl.id === templateId) || null;
}

export function getDefaultTemplate() {
  return getTemplate(state.defaultTemplateId) || state.templates[0];
}

// A deck's cards include its sub-decks' cards: selecting a parent studies and
// browses the whole group, which is the point of nesting. Cards themselves
// always belong to exactly one deck (their own `deckId`), so the daily limits
// below still bill each card to the sub-deck it actually lives in.
// The phone studies one language at a time (its badge), and Cards shows only
// that language's cards: `state.cardLanguage`, "" for every language (the
// computer). A card whose language can't be told stays in every one.
export function inCardLanguage(card, want = state.cardLanguage) {
  if (!want) return true;
  const lang = cardLanguage(card);
  return !lang || lang === want;
}
export function studyCards() {
  return state.cardLanguage ? state.cards.filter((card) => inCardLanguage(card)) : state.cards;
}

export function cardsInDeck(deckId) {
  if (deckId === "all") return studyCards();
  const ids = new Set(subtreeIds(state.decks, deckId));
  return studyCards().filter((card) => ids.has(card.deckId || DEFAULT_DECK_ID));
}

// Cards filed directly in this deck, ignoring sub-decks (deletion, counts).
export function cardsDirectlyInDeck(deckId) {
  return state.cards.filter(
    (card) => (card.deckId || DEFAULT_DECK_ID) === deckId,
  );
}

export function getChildDecks(deckId) {
  return childDecks(state.decks, deckId);
}

// "Parent / Child" for a sub-deck, plain name otherwise — used where the deck
// needs to be identifiable on its own (the panel heading, pickers).
export function deckPath(deckId) {
  const deck = getDeck(deckId);
  if (!deck) return deckName(deckId);
  const parent = deck.parentId ? getDeck(deck.parentId) : null;
  return parent ? `${parent.name} / ${deck.name}` : deck.name;
}

// Duplicate detection: the existing card for a word, if any.
export function findCardByWord(word) {
  const needle = String(word || "").trim();
  if (!needle) return null;
  return state.cards.find((card) => (card.word || card.front) === needle) || null;
}

// ---- Daily stats & limits ---------------------------------------------------
// Tracks how many new cards were introduced and reviews done today, per deck,
// so a big import doesn't produce a 400-card day.

function todayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function loadDailyStats(now = Date.now()) {
  const stored = loadJson(STORAGE_KEYS.dailyStats, null);
  if (stored && stored.date === todayKey(now)) return stored;
  return { date: todayKey(now), perDeck: {} };
}

let _dailyStats = loadDailyStats();

export function getDailyStats(deckId, now = Date.now()) {
  if (_dailyStats.date !== todayKey(now)) _dailyStats = loadDailyStats(now);
  return _dailyStats.perDeck[deckId] || { newSeen: 0, reviews: 0 };
}

// Called once per grading, with the card's *pre-grade* state.
export function recordStudy(card, now = Date.now()) {
  if (_dailyStats.date !== todayKey(now)) _dailyStats = loadDailyStats(now);
  const deckId = card.deckId || DEFAULT_DECK_ID;
  const stats = (_dailyStats.perDeck[deckId] ??= { newSeen: 0, reviews: 0 });
  if (card.state === "new") stats.newSeen += 1;
  else if (card.state === "review") stats.reviews += 1;
  storeString(STORAGE_KEYS.dailyStats, JSON.stringify(_dailyStats));
}

export function deckLimits(deckId) {
  const deck = getDeck(deckId);
  return {
    newPerDay: deck?.newPerDay ?? DEFAULT_NEW_PER_DAY,
    reviewsPerDay: deck?.reviewsPerDay ?? DEFAULT_REVIEWS_PER_DAY,
  };
}

// ---- Review queue -----------------------------------------------------------
// Learning/relearning cards that are due come first (they're the "again in a
// few minutes" cards), then due reviews, then new cards — the latter two
// capped by their deck's daily limits.

export function getReviewQueue(deckId = state.selectedDeckId, now = Date.now()) {
  const byDue = (a, b) => a.due - b.due;
  const learning = [];
  const review = [];
  const fresh = [];
  for (const card of cardsInDeck(deckId)) {
    const cardState = card.state || "new";
    if (cardState === "learning" || cardState === "relearning") {
      if (card.due <= now) learning.push(card);
    } else if (cardState === "review") {
      if (card.due <= now) review.push(card);
    } else {
      fresh.push(card);
    }
  }
  review.sort(byDue);
  fresh.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  // Apply per-deck daily allowances (each card counts against its own deck,
  // so the "All decks" view respects every deck's limit).
  const allowance = new Map();
  const remaining = (card, kind) => {
    const id = card.deckId || DEFAULT_DECK_ID;
    if (!allowance.has(id)) {
      const limits = deckLimits(id);
      const stats = getDailyStats(id, now);
      allowance.set(id, {
        new: Math.max(0, limits.newPerDay - stats.newSeen),
        review: Math.max(0, limits.reviewsPerDay - stats.reviews),
      });
    }
    const slot = allowance.get(id);
    if (slot[kind] <= 0) return false;
    slot[kind] -= 1;
    return true;
  };

  return [
    ...learning.sort(byDue),
    ...review.filter((card) => remaining(card, "review")),
    ...fresh.filter((card) => remaining(card, "new")),
  ];
}

// Counts for the review panel: how much work is on the table right now.
export function getQueueCounts(deckId = state.selectedDeckId, now = Date.now()) {
  const queue = getReviewQueue(deckId, now);
  const counts = { new: 0, learning: 0, review: 0 };
  for (const card of queue) {
    const cardState = card.state || "new";
    if (cardState === "learning" || cardState === "relearning") counts.learning += 1;
    else if (cardState === "review") counts.review += 1;
    else counts.new += 1;
  }
  return counts;
}

// Earliest future due among learning cards — drives the "next card in 3m"
// countdown when the queue is momentarily empty.
export function nextLearningDue(deckId = state.selectedDeckId, now = Date.now()) {
  let earliest = null;
  for (const card of cardsInDeck(deckId)) {
    const cardState = card.state || "new";
    if (cardState !== "learning" && cardState !== "relearning") continue;
    if (card.due > now && (earliest === null || card.due < earliest)) {
      earliest = card.due;
    }
  }
  return earliest;
}

// Back-compat alias used for "due" badges: everything the queue would serve.
export function getDueCards(deckId = state.selectedDeckId) {
  return getReviewQueue(deckId);
}

// The card currently up for review, or null when the queue is empty.
export function getCurrentReviewCard() {
  return getReviewQueue()[0] || null;
}

export function saveCards() {
  storeString(STORAGE_KEYS.cards, JSON.stringify(state.cards));
}

export function saveDecks() {
  storeString(STORAGE_KEYS.decks, JSON.stringify(state.decks));
}

// One spelling per word: case doesn't make an English word a different word.
// Chinese has no case, so this leaves it alone; the two scripts are matched
// at render time instead (savedWordForms), because that needs the converter.
//
// Turkish and Azerbaijani pair I with ı and İ with i, so lowercasing follows
// the open video's language: plain toLowerCase made a sentence-initial "İyi"
// "i̇yi" (i plus a combining dot) and "Işık" "işık", neither of them the word
// the same line has mid-sentence.
const DOTTED_I = new Set(["tr", "az"]);

export function knownKey(word, lang = state.learningLang) {
  const text = String(word || "").trim();
  return DOTTED_I.has(String(lang || "").split(/[-_]/)[0]) ? text.toLocaleLowerCase("tr") : text.toLowerCase();
}

export function isKnownWord(word) {
  const key = knownKey(word);
  return Boolean(key) && state.knownWords.includes(key);
}

export function setWordKnown(word, known) {
  const key = knownKey(word);
  if (!key) return;
  const has = state.knownWords.includes(key);
  if (known === has) return;
  state.knownWords = known
    ? [...state.knownWords, key]
    : state.knownWords.filter((w) => w !== key);
  saveKnownWords();
}

// Several at once, saved once — a whole line's worth from "Line Known".
// Returns the stored entries that actually changed, so the caller can undo
// exactly those and nothing that was already known.
export function setWordsKnown(words, known) {
  const changed = [];
  const current = new Set(state.knownWords);
  for (const word of words) {
    const key = knownKey(word);
    if (!key || current.has(key) === known) continue;
    if (known) current.add(key);
    else current.delete(key);
    changed.push(key);
  }
  if (!changed.length) return changed;
  state.knownWords = known
    ? [...state.knownWords, ...changed]
    : state.knownWords.filter((w) => current.has(w));
  saveKnownWords();
  return changed;
}

export function saveKnownWords() {
  storeString(STORAGE_KEYS.knownWords, JSON.stringify(state.knownWords));
}

export function saveTemplates() {
  storeString(STORAGE_KEYS.templates, JSON.stringify(state.templates));
}

export function setDefaultTemplate(templateId) {
  state.defaultTemplateId = templateId;
  storeString(STORAGE_KEYS.defaultTemplate, templateId);
}

export function setLastDeck(deckId) {
  state.lastDeckId = deckId || DEFAULT_DECK_ID;
  storeString(STORAGE_KEYS.lastDeck, state.lastDeckId);
}

export function setLastView(view) {
  state.lastView = view || "study";
  storeString(STORAGE_KEYS.view, state.lastView);
}

// Which page the settings wheel is parked on. Same reasoning as the tab above:
// coming back to Settings and finding yourself somewhere else reads as the app
// forgetting what you were doing.
export function setSettingsPage(page) {
  state.settingsPage = page || "appearance";
  storeString(STORAGE_KEYS.settingsPage, state.settingsPage);
}

// A reader's script preference is a stable thing, not a per-image decision.
export function setZhScript(script) {
  state.zhScript = script === "simp" || script === "trad" ? script : "";
  storeString(STORAGE_KEYS.zhScript, state.zhScript);
}

// The rest of the per-view UI state that should survive a reload: which deck
// is being browsed, the two search boxes, and the translate target. Each goes
// through a setter so every call site persists it — assigning the state field
// directly would leave storage stale.
export function setSelectedDeck(deckId) {
  state.selectedDeckId = deckId || "all";
  storeString(STORAGE_KEYS.selectedDeck, state.selectedDeckId);
}

export function setCardSearch(query) {
  state.cardSearch = query || "";
  storeString(STORAGE_KEYS.cardSearch, state.cardSearch);
}

export function setTranscriptSearch(query) {
  state.transcriptSearch = query || "";
  storeString(STORAGE_KEYS.transcriptSearch, state.transcriptSearch);
}

export function setTranslateTo(code) {
  state.translateTo = code || "en";
  storeString(STORAGE_KEYS.translateTo, state.translateTo);
}

export function setBackupEnabled(enabled) {
  state.backupEnabled = Boolean(enabled);
  storeString(STORAGE_KEYS.backupEnabled, state.backupEnabled ? "1" : "0");
}

export function setBackupInterval(minutes) {
  const value = Number(minutes);
  state.backupIntervalMin = Number.isFinite(value) && value > 0 ? value : 10;
  storeString(STORAGE_KEYS.backupInterval, String(state.backupIntervalMin));
}

// Rough size of everything stored under our prefix. localStorage holds UTF-16,
// so a character is two bytes; keys count too. It's an estimate, and labelled
// as one — browsers don't expose the real per-origin figure for localStorage.
export function storageUsage() {
  try {
    let bytes = 0;
    const entries = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(STORAGE_PREFIX)) continue;
      const size = (key.length + (localStorage.getItem(key)?.length || 0)) * 2;
      bytes += size;
      entries.push({ key, bytes: size });
    }
    entries.sort((a, b) => b.bytes - a.bytes);
    return { bytes, entries, available: true };
  } catch {
    return { bytes: 0, entries: [], available: false };
  }
}

export function saveSources() {
  storeString(STORAGE_KEYS.sources, JSON.stringify(state.sources));
}

// The player session that survives a reload: which imported source is loaded,
// its raw subtitles, and the lookup language. Restored on startup so a live
// video (a server-hosted import the browser brings back on tab-restore) keeps
// its real transcript instead of snapping back to the sample.
export function saveSession(session) {
  storeString(STORAGE_KEYS.session, JSON.stringify(session));
}

export function loadSession() {
  return loadJson(STORAGE_KEYS.session, null);
}

export function clearSession() {
  try {
    localStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    // storage unavailable — nothing persisted to clear
  }
}
