// First: on the phone edition this puts the in-page engine behind api()
// before any other module can ask the (absent) server anything.
import { linkedJustNow, markLinked, offerForApp } from "./phone/boot.mjs";
import { appLinkUrl } from "./phone/remote.mjs";
import { IS_PHONE } from "./edition.mjs";
import { fillSentences } from "./cardsentences.mjs";
import {
  state,
  saveSources,
  saveSession,
  loadSession,
  clearSession,
  saveDecks,
  getDeck,
  deckName,
  getChildDecks,
  cardsInDeck,
  DEFAULT_NEW_PER_DAY,
  DEFAULT_REVIEWS_PER_DAY,
  STORAGE_KEYS,
  setLastView,
  setSettingsPage,
  setSelectedDeck,
  setCardSearch,
  setTranscriptSearch,
  setTranslateTo,
  setStorageErrorHandler,
  setBackupEnabled,
  setBackupInterval,
  storageUsage,
  saveCards,
} from "./state.mjs";
import { locateCards, groupByVideo } from "./cardlocate.mjs";
import { repairCards, relinkCards, completeSentences } from "./cardrepair.mjs";
import { meaningLanguage } from "./languages.mjs";
import { loadSubtitles, sampleOriginal, sampleTranslation } from "./subtitle.mjs";
import {
  flipReviewCard,
  gradeCard,
  shuffleCards,
  exportCards,
  exportAnkiTsv,
  importCardsFromText,
  addDeck,
  renameDeck,
  deleteDeck,
  nestDeck,
  removeCards,
} from "./flashcards.mjs";
import { validateNesting } from "./carddata.mjs";
import {
  startAutoBackup,
  backupNow,
  backupStatus,
  listBackups,
  readBackup,
} from "./backup.mjs";
import { startSync, syncStatus } from "./sync.mjs";
import { describeReport } from "./portability.mjs";
import { createWheel } from "./wheel.mjs";
import { paintHighlight, clearHighlight } from "./imagehighlight.mjs";
import { chooseScript } from "./zhscript.mjs";
import { romanizeSubtitles } from "./romanize.mjs";
import { renderHealth } from "./health.mjs";
import { setupLlmDialog, promptLlmSetupIfNeeded, openLlmSetup, chatModelReady, openLlmSetupAndWait } from "./llmsetup.mjs";
import {
  createAccentDial,
  applyAccent,
  accentFor,
  accentNote,
  storedAccent,
  storeAccent,
} from "./appearance.mjs";
import { setupTemplateEditor, setupTemplateManager } from "./templates.mjs";
import { setupCardModal, openCardModal } from "./cardmodal.mjs";
import { showToast } from "./toast.mjs";
import {
  syncToVideo,
  loopActiveLine,
  saveActiveLine,
  stepLine,
  togglePlayback,
} from "./player.mjs";
import { studyAction } from "./shortcuts.mjs";
import { setupVideos, enqueue, enqueueFile, renderVideos, storedId } from "./videos.mjs";
import {
  populateLanguageSelects,
  syncTranslateLangs,
  swapLanguages,
  runTranslation,
  syncTranslateButton,
} from "./translate.mjs";
import {
  renderAll,
  renderTranscript,
  startHighlightLoop,
  watchPlayerPointer,
  watchTranscriptScroll,
  setupTranscriptDelegation,
  renderCardList,
  renderReviewCard,
  suggestedGrade,
  visibleCards,
  setElements,
  setSourceStatus,
  flipWithTurn,
  setSourceJumper,
  setPracticeOpener,
  markActiveLineKnown,
  openWordsToLearn,
  forgetKnownWords,
} from "./ui.mjs";
import { setupPractice, openPractice } from "./practice.mjs";
import { setupMiniPlayer } from "./miniplayer.mjs";
import { setupSplitter } from "./splitter.mjs";
import { setupPhone, renderPhoneSettings } from "./phone.mjs";
import { api } from "./backend.mjs";
import { registerServiceWorker } from "./pwa.mjs";

const els = {
  video: document.querySelector("#video"),
  emptyPlayer: document.querySelector("#emptyPlayer"),
  playerShell: document.querySelector("#playerShell"),
  playerWrap: document.querySelector("#playerWrap"),
  miniDrag: document.querySelector("#miniDrag"),
  miniDragSurface: document.querySelector("#miniDragSurface"),
  miniExpand: document.querySelector("#miniExpand"),
  videoInput: document.querySelector("#videoInput"),
  videoMode: document.querySelector("#videoMode"),
  videoBrowse: document.querySelector("#videoBrowse"),
  sourceUrl: document.querySelector("#sourceUrl"),
  queueUrl: document.querySelector("#queueUrl"),
  videoList: document.querySelector("#videoList"),
  videoListHead: document.querySelector("#videoListHead"),
  videoSelectAll: document.querySelector("#videoSelectAll"),
  videoDeleteSelected: document.querySelector("#videoDeleteSelected"),
  sourceStatus: document.querySelector("#sourceStatus"),
  transcript: document.querySelector("#transcript"),
  provisionalNote: document.querySelector("#provisionalNote"),
  localFileNote: document.querySelector("#localFileNote"),
  localFileText: document.querySelector("#localFileText"),
  transcribeFile: document.querySelector("#transcribeFile"),
  subtitleCount: document.querySelector("#subtitleCount"),
  cardCount: document.querySelector("#cardCount"),
  reviewDue: document.querySelector("#reviewDue"),
  searchInput: document.querySelector("#searchInput"),
  loopLine: document.querySelector("#loopLine"),
  zhScriptToggle: document.querySelector("#zhScriptToggle"),
  newWordCount: document.querySelector("#newWordCount"),
  zhSimp: document.querySelector("#zhSimp"),
  zhTrad: document.querySelector("#zhTrad"),
  saveLine: document.querySelector("#saveLine"),
  lineKnown: document.querySelector("#lineKnown"),
  translateFrom: document.querySelector("#translateFrom"),
  translateTo: document.querySelector("#translateTo"),
  swapLangs: document.querySelector("#swapLangs"),
  translateButton: document.querySelector("#translateButton"),
  translateStatus: document.querySelector("#translateStatus"),
  themeToggle: document.querySelector("#themeToggle"),
  cardList: document.querySelector("#cardList"),
  reviewCard: document.querySelector("#reviewCard"),
  flipCard: document.querySelector("#flipCard"),
  shuffleCards: document.querySelector("#shuffleCards"),
  exportCards: document.querySelector("#exportCards"),
  cookieModeNone: document.querySelector("#cookieModeNone"),
  cookieModeBrowser: document.querySelector("#cookieModeBrowser"),
  cookieModeFile: document.querySelector("#cookieModeFile"),
  cookieBrowserSection: document.querySelector("#cookieBrowserSection"),
  cookieFileSection: document.querySelector("#cookieFileSection"),
  cookieBrowser: document.querySelector("#cookieBrowser"),
  cookiesTxt: document.querySelector("#cookiesTxt"),
  cookieFileState: document.querySelector("#cookieFileState"),
  removeCookieFile: document.querySelector("#removeCookieFile"),
  saveCookies: document.querySelector("#saveCookies"),
  cookieStatus: document.querySelector("#cookieStatus"),
  cardModal: document.querySelector("#cardModal"),
  cardModalTitle: document.querySelector("#cardModalTitle"),
  templateTrigger: document.querySelector("#templateTrigger"),
  templateTriggerName: document.querySelector("#templateTriggerName"),
  templateMenu: document.querySelector("#templateMenu"),
  templateDesc: document.querySelector("#templateDesc"),
  previewSide: document.querySelector("#previewSide"),
  previewFlip: document.querySelector("#previewFlip"),
  previewFace: document.querySelector("#previewFace"),
  modalFields: document.querySelector("#modalFields"),
  openPreview: document.querySelector("#openPreview"),
  previewDialog: document.querySelector("#previewDialog"),
  previewFaces: document.querySelector("#previewFaces"),
  previewFacesNote: document.querySelector("#previewFacesNote"),
  previewSaveType: document.querySelector("#previewSaveType"),
  modalDeckList: document.querySelector("#modalDeckList"),
  modalNewDeck: document.querySelector("#modalNewDeck"),
  modalRenameError: document.querySelector("#modalRenameError"),
  modalNewDeckRow: document.querySelector("#modalNewDeckRow"),
  deckEmojiTrigger: document.querySelector("#deckEmojiTrigger"),
  emojiDialog: document.querySelector("#emojiDialog"),
  deckEmojiInput: document.querySelector("#deckEmojiInput"),
  deckEmojiChips: document.querySelector("#deckEmojiChips"),
  modalNewDeckName: document.querySelector("#modalNewDeckName"),
  modalNewDeckCreate: document.querySelector("#modalNewDeckCreate"),
  modalDeckError: document.querySelector("#modalDeckError"),
  modalError: document.querySelector("#modalError"),
  modalSave: document.querySelector("#modalSave"),
  newCardButton: document.querySelector("#newCardButton"),
  deckNav: document.querySelector("#deckNav"),
  deckTitle: document.querySelector("#deckTitle"),
  newDeck: document.querySelector("#newDeck"),
  newDeckForm: document.querySelector("#newDeckForm"),
  newDeckName: document.querySelector("#newDeckName"),
  newDeckError: document.querySelector("#newDeckError"),
  renameDeck: document.querySelector("#renameDeck"),
  renameDeckForm: document.querySelector("#renameDeckForm"),
  renameDeckName: document.querySelector("#renameDeckName"),
  renameDeckCancel: document.querySelector("#renameDeckCancel"),
  renameDeckError: document.querySelector("#renameDeckError"),
  deleteDeck: document.querySelector("#deleteDeck"),
  deckMenu: document.querySelector(".card-tools .overflow-menu"),
  deckMenuSep: document.querySelector("#deckMenuSep"),
  practiceDialog: document.querySelector("#practiceDialog"),
  practiceMain: document.querySelector("#practiceMain"),
  practiceChar: document.querySelector("#practiceChar"),
  practiceProgress: document.querySelector("#practiceProgress"),
  practiceBoard: document.querySelector("#practiceBoard"),
  practiceFeedback: document.querySelector("#practiceFeedback"),
  practiceHint: document.querySelector("#practiceHint"),
  practiceReveal: document.querySelector("#practiceReveal"),
  practiceSummary: document.querySelector("#practiceSummary"),
  practiceSummaryText: document.querySelector("#practiceSummaryText"),
  practiceGradeRow: document.querySelector("#practiceGradeRow"),
  deckSettings: document.querySelector("#deckSettings"),
  deckSettingsDialog: document.querySelector("#deckSettingsDialog"),
  deckNewPerDay: document.querySelector("#deckNewPerDay"),
  deckReviewsPerDay: document.querySelector("#deckReviewsPerDay"),
  deckSettingsSave: document.querySelector("#deckSettingsSave"),
  nestDeck: document.querySelector("#nestDeck"),
  nestDeckDialog: document.querySelector("#nestDeckDialog"),
  nestDeckName: document.querySelector("#nestDeckName"),
  nestDeckParent: document.querySelector("#nestDeckParent"),
  nestDeckError: document.querySelector("#nestDeckError"),
  nestDeckSave: document.querySelector("#nestDeckSave"),
  restoreBackup: document.querySelector("#restoreBackup"),
  locateWords: document.querySelector("#locateWords"),
  backupList: document.querySelector("#backupList"),
  restoreDir: document.querySelector("#restoreDir"),
  backupNow: document.querySelector("#backupNow"),
  backupEnabled: document.querySelector("#backupEnabled"),
  backupInterval: document.querySelector("#backupInterval"),
  backupStatus: document.querySelector("#backupStatus"),
  syncStatus: document.querySelector("#syncStatus"),
  exportFromData: document.querySelector("#exportFromData"),
  importFileSettings: document.querySelector("#importFileSettings"),
  usageFill: document.querySelector("#usageFill"),
  usageText: document.querySelector("#usageText"),
  imagesMode: document.querySelector("#imagesMode"),
  imagePane: document.querySelector("#imagePane"),
  imageView: document.querySelector("#imageView"),
  imageHighlight: document.querySelector("#imageHighlight"),
  imageInput: document.querySelector("#imageInput"),
  imageBrowse: document.querySelector("#imageBrowse"),
  dropMessage: document.querySelector("#dropMessage"),
  settingsWheel: document.querySelector("#settingsWheel"),
  healthList: document.querySelector("#healthList"),
  healthRefresh: document.querySelector("#healthRefresh"),
  healthStatus: document.querySelector("#healthStatus"),
  settingsLayout: document.querySelector("#settingsLayout"),
  themeDark: document.querySelector("#themeDark"),
  themeLight: document.querySelector("#themeLight"),
  tonesOn: document.querySelector("#tonesOn"),
  tonesOff: document.querySelector("#tonesOff"),
  accentBay: document.querySelector("#accentBay"),
  accentDial: document.querySelector("#accentDial"),
  accentFace: document.querySelector("#accentFace"),
  accentHub: document.querySelector("#accentHub"),
  accentName: document.querySelector("#accentName"),
  accentNote: document.querySelector("#accentNote"),
  accentPill: document.querySelector("#accentPill"),
  applyAccent: document.querySelector("#applyAccent"),
  emptyCards: document.querySelector("#emptyCards"),
  emptyCardsDialog: document.querySelector("#emptyCardsDialog"),
  emptyCardsText: document.querySelector("#emptyCardsText"),
  emptyCardsConfirm: document.querySelector("#emptyCardsConfirm"),
  deckDeleteDialog: document.querySelector("#deckDeleteDialog"),
  deckDeleteText: document.querySelector("#deckDeleteText"),
  deckDeleteConfirm: document.querySelector("#deckDeleteConfirm"),
  cardSearch: document.querySelector("#cardSearch"),
  reviewProgress: document.querySelector("#reviewProgress"),
  exportAnki: document.querySelector("#exportAnki"),
  importFile: document.querySelector("#importFile"),
  manageTemplates: document.querySelector("#manageTemplates"),
  templatesDialog: document.querySelector("#templatesDialog"),
  templatesList: document.querySelector("#templatesList"),
  newTemplate: document.querySelector("#newTemplate"),
  templateDialog: document.querySelector("#templateDialog"),
  tplEditorTitle: document.querySelector("#tplEditorTitle"),
  tplName: document.querySelector("#tplName"),
  tplFrontFields: document.querySelector("#tplFrontFields"),
  tplBackFields: document.querySelector("#tplBackFields"),
  tplStrokes: document.querySelector("#tplStrokes"),
  tplError: document.querySelector("#tplError"),
  tplSave: document.querySelector("#tplSave"),
};

setElements(els);

// Settings owns two long-lived controls: the wheel of pages and the colour
// dial. `appliedAccent` is the scheme the whole app is wearing; the dial can
// sit on a different one while you're trying it out.
let settingsPages = null;
// Set by setupImagesMode; restoreSession needs it and lives outside that closure.
let enterImagesMode = null;
let accentDial = null;
let appliedAccent = storedAccent();

function init() {
  setTheme(localStorage.getItem(STORAGE_KEYS.theme) || "dark", { store: false });
  // Before anything else can try to save: a failed write is silent inside
  // state.mjs by design, and this is what makes it audible. Fires once per
  // session, while the data is still in memory and exportable.
  setStorageErrorHandler(() => {
    showToast(
      "Couldn't save — this browser's storage is full or blocked. Export a copy now.",
      {
        duration: 20000,
        actions: [
          { label: "Export", onClick: exportCards },
          { label: "Back up", onClick: backupNow },
        ],
      },
    );
  });
  bindEvents();
  populateLanguageSelects(els);
  restoreSession();
  // After the session, so the list knows which video is open.
  setupVideos({
    state,
    saveSources,
    els,
    onOpen: (source) => openSource(source),
    onDelete: (sources) => deleteSources(sources),
    onReady: (source) => {
      // The file still playing is the one just transcribed: put its subtitles
      // under it, where it is, rather than asking.
      if (localFile && source.id === localFile.sourceId && els.video.src.startsWith("blob:")) {
        const at = els.video.currentTime;
        const play = !els.video.paused;
        openSource(source, { at, play }).then((opened) => {
          if (opened) showToast(`“${source.title}” is transcribed. ${IS_PHONE ? "Tap" : "Click"} any word to look it up.`);
        });
        return;
      }
      showToast(`“${source.title}” is ready.`, {
        actions: [{ label: "Open", onClick: () => openSource(source) }],
        duration: 15_000,
      });
    },
    onFailed: (source) => {
      if (localFile && source.id === localFile.sourceId) showLocalFileNote("failed", source.error);
    },
  });
  els.transcribeFile.addEventListener("click", async () => {
    if (!localFile) return;
    // On a phone, Groq writes the subtitles: with no key, ask for one now and
    // carry on once it's saved, rather than start a job that can only fail.
    if (IS_PHONE && !(await chatModelReady()) && !(await openLlmSetupAndWait())) return;
    localFile.sourceId = enqueueFile(localFile.file).id;
    showLocalFileNote("queued");
  });
  restoreUiState();
  renderAll(els);
  setupTranscriptDelegation(els);
  setupMiniPlayer(els);
  setupPhone();
  setupSplitter({
    workspace: document.querySelector("#studyView .workspace"),
    divider: document.querySelector("#paneDivider"),
  });
  setupLlmDialog({
    onSaved: (status) => {
      showToast(
        status.configured
          ? `Saved. ${IS_PHONE ? "Tapped" : "Clicked"} words now get meanings that fit the sentence.`
          : IS_PHONE
            ? "Offline only. Add a Groq key later in Settings → Groq key."
            : "Offline only. You can set up a chat model later in Settings → What's running.",
      );
      if (state.settingsPage === "groq") renderGroqSettings();
      // The "What's running" row describes this choice.
      if (state.settingsPage === "health") renderHealth(els, { force: true });
    },
  });
  promptLlmSetupIfNeeded();
  setupTemplateEditor(els);
  setupTemplateManager(els, () => renderAll(els));
  setupCardModal(els);
  setupPractice(els);
  setPracticeOpener(openPractice);
  setSourceJumper(jumpToSource);
  // Opens from a home screen with no connection (sw.js); never blocks.
  registerServiceWorker();
  if (offerForApp) {
    // Scanned on Android: the code opened the browser. The app is linked by
    // handing it the same offer.
    const here = location.origin + location.pathname;
    showToast("This browser is linked to your computer. Using the Stele app? Link it too.", {
      actions: [{ label: "Open in the Stele app", onClick: () => (location.href = appLinkUrl(offerForApp, here)) }],
      duration: 60_000,
    });
  } else if (linkedJustNow) showToast("Linked to your computer. Paste a video link to import it there and keep it on this phone.");
  // The phone edition has no server to back up to, sync through or keep
  // cookies on: its data moves by Export and Import (Settings → Your data).
  if (IS_PHONE) return;
  loadCookieSettings();
  startAutoBackup();
  // Cards made on the phone show up here and the other way round (sync.mjs).
  startSync({
    applied: (touched) => {
      // Cards from elsewhere may be missing what a card here would have.
      if (touched?.has("cards")) repairCardsQuietly();
      renderAll(els);
      renderVideos();
      if (state.lastView === "settings") renderDataPanel();
    },
  });
}

function bindEvents() {
  document.querySelectorAll(".nav-tab").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });

  els.themeToggle.addEventListener("click", toggleTheme);
  els.videoInput.addEventListener("change", handleVideoInput);
  els.video.addEventListener("timeupdate", () => syncToVideo(els));
  els.video.addEventListener("pause", persistPlaybackTime);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistPlaybackTime();
  });
  startHighlightLoop(els);
  watchPlayerPointer(els);
  watchTranscriptScroll(els);
  els.searchInput.addEventListener("input", () => {
    setTranscriptSearch(els.searchInput.value);
    renderTranscript(els);
  });
  els.translateTo.addEventListener("change", () =>
    setTranslateTo(els.translateTo.value),
  );
  els.loopLine.addEventListener("click", () => loopActiveLine(els));
  els.saveLine.addEventListener("click", () => saveActiveLine(els));
  els.newWordCount.addEventListener("click", () => openWordsToLearn(els));
  els.lineKnown.addEventListener("click", () => {
    const added = markActiveLineKnown(els);
    if (added === null) {
      showToast("This line is hidden by the search — clear it to mark the line.");
    } else if (!added.length) {
      showToast("Nothing new in this line — every word is already known or saved.");
    } else {
      // Undo takes back exactly these, not words that were known before.
      showToast(
        added.length === 1 ? "Marked 1 word as known." : `Marked ${added.length} words as known.`,
        { actions: [{ label: "Undo", onClick: () => forgetKnownWords(added, els) }] },
      );
    }
  });
  els.swapLangs.addEventListener("click", () => swapLanguages(els));
  els.translateButton.addEventListener("click", () => runTranslation(els));
  els.queueUrl.addEventListener("click", addLinks);
  els.sourceUrl.addEventListener("keydown", (e) => { if (e.key === "Enter") addLinks(); });
  els.newCardButton.addEventListener("click", () => openCardModal());
  bindDeckEvents();
  els.flipCard.addEventListener("click", () => flipWithTurn(flipReviewCard));
  document.querySelectorAll("#cardsView .grade-button").forEach((button) => {
    button.addEventListener("click", () => gradeCard(button.dataset.grade));
  });
  document.addEventListener("keydown", handleReviewKeys);
  // Capture, not bubble. The browser's own video controls act on Space at the
  // video element; a listener on document only hears about it afterwards, by
  // which point the control had already paused and our toggle turned it back
  // on. Capturing runs before the video gets it, so preventDefault means the
  // native control never acts and only one thing decides.
  document.addEventListener("keydown", handleStudyKeys, true);
  els.shuffleCards.addEventListener("click", shuffleCards);
  els.exportCards.addEventListener("click", exportCards);
  els.exportAnki.addEventListener("click", exportAnkiTsv);
  const importFromInput = async (input) => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    const result = importCardsFromText(await file.text());
    showToast(result.error ? result.error : describeReport(result.report));
  };
  els.importFile.addEventListener("change", () => importFromInput(els.importFile));
  els.importFileSettings.addEventListener("change", async () => {
    await importFromInput(els.importFileSettings);
    renderDataPanel();
  });

  // The menu entry is a signpost now: the panel itself lives in Settings, so
  // send the wheel to it rather than dropping the user on whichever page it
  // was last left on.
  els.restoreBackup.addEventListener("click", () => {
    switchView("settings");
    settingsPages?.selectById("backups");
  });
  els.locateWords.addEventListener("click", locateAllWords);
  els.backupEnabled.addEventListener("change", () => {
    setBackupEnabled(els.backupEnabled.checked);
    renderDataPanel();
  });
  els.backupInterval.addEventListener("change", () => {
    setBackupInterval(els.backupInterval.value);
    renderDataPanel();
  });
  els.exportFromData.addEventListener("click", exportCards);
  els.backupNow.addEventListener("click", async () => {
    els.backupNow.disabled = true;
    const result = await backupNow();
    els.backupNow.disabled = false;
    renderDataPanel();
    if (!result) {
      showToast("Couldn't save a backup — is the server running?");
      return;
    }
    renderBackupList();
  });

  setupSettings();
  setupImagesMode();
  // One control, one behaviour: press it and you get the other script. Which
  // half of it was pressed doesn't matter — the lit half is a readout, not a
  // pair of targets.
  els.zhScriptToggle.addEventListener("click", () => {
    const next = state.zhScript === "trad" ? "simp" : "trad";
    chooseScript(next, els, () => renderTranscript(els));
  });

  els.cookieModeNone.addEventListener("click", () => setCookieMode("none"));
  els.cookieModeBrowser.addEventListener("click", () => setCookieMode("browser"));
  els.cookieModeFile.addEventListener("click", () => setCookieMode("file"));
  els.saveCookies.addEventListener("click", saveCookieSettings);
  els.removeCookieFile.addEventListener("click", removeCookieFile);
}

// Browsers don't report a localStorage quota, but ~5 MB is the near-universal
// figure. Shown as an estimate, because that's what it is.
const ESTIMATED_QUOTA = 5 * 1024 * 1024;

function formatAgo(timestamp) {
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"} ago`;
}

// The "where is my data" half of the panel: how full this browser's storage is,
// and whether backups are actually happening.
function renderDataPanel() {
  const usage = storageUsage();
  const share = Math.min(1, usage.bytes / ESTIMATED_QUOTA);
  els.usageFill.style.width = `${Math.max(2, share * 100)}%`;
  els.usageFill.className = share > 0.9 ? "full" : share > 0.66 ? "warn" : "";
  const kb = Math.max(1, Math.round(usage.bytes / 1024));
  els.usageText.textContent = usage.available
    ? `${state.cards.length} cards using about ${kb} KB of an estimated 5 MB limit.`
    : "This browser isn't allowing storage — nothing is being saved.";

  const status = backupStatus();
  els.backupInterval.disabled = !status.enabled;
  if (!status.enabled) {
    els.backupStatus.textContent =
      "Off. Nothing outside this browser is keeping a copy.";
  } else if (status.error) {
    els.backupStatus.textContent = `Last attempt failed: ${status.error}`;
  } else if (status.lastBackupAt) {
    els.backupStatus.textContent = `Last backed up ${formatAgo(status.lastBackupAt)}.`;
  } else {
    els.backupStatus.textContent = status.pending
      ? "Waiting for the first snapshot of this session."
      : "Nothing new to back up yet.";
  }

  const sync = syncStatus();
  els.syncStatus.textContent = sync.error
    ? `Sync: ${sync.error}`
    : sync.lastSyncAt
      ? `Cards synced with the computer ${formatAgo(sync.lastSyncAt)}.`
      : "Sync: connecting to the computer…";
}

// Backup list: newest first, each row restoring by merging that snapshot in.
// Restoring can only add — mergeImport skips ids that already exist — so it's
// safe to try one without losing what's on screen.
async function renderBackupList() {
  els.backupList.textContent = "";
  els.restoreDir.textContent = "";
  const { files = [], dir, error } = await listBackups();
  if (error || !files.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent =
      error || "No snapshots yet — one is saved a few minutes after you start.";
    els.backupList.append(empty);
  }
  if (dir) els.restoreDir.textContent = `Saved in ${dir}`;
  for (const file of files) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "backup-item";
    const when = document.createElement("span");
    when.textContent = new Date(file.savedAt).toLocaleString();
    const size = document.createElement("span");
    size.className = "backup-size";
    size.textContent = `${Math.max(1, Math.round(file.bytes / 1024))} KB`;
    button.append(when, size);
    button.addEventListener("click", async () => {
      const text = await readBackup(file.name);
      if (text === null) {
        showToast("Couldn't read that backup.");
        return;
      }
      const result = importCardsFromText(text);
      showToast(result.error ? result.error : describeReport(result.report));
      renderDataPanel();
    });
    els.backupList.append(button);
  }
}

// Study shortcuts (reader view only): Space plays, ←/→ step a line, R replays
// it, S saves it. The rules live in shortcuts.mjs so they can be tested; this
// reads the DOM state they need and runs the action.
const STUDY_ACTIONS = {
  playPause: (els) => togglePlayback(els),
  prevLine: (els) => stepLine(-1, els),
  nextLine: (els) => stepLine(1, els),
  replayLine: (els) => (loopActiveLine(els), true),
  saveLine: (els) => (saveActiveLine(els), true),
};

function handleStudyKeys(event) {
  const action = studyAction({
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    tagName: event.target?.tagName,
    repeat: event.repeat,
    inWord: Boolean(event.target?.closest?.(".word")),
    defaultPrevented: event.defaultPrevented,
    viewActive: document.querySelector("#studyView").classList.contains("active"),
    dialogOpen: Boolean(document.querySelector("dialog[open]")),
  });
  if (!action) return;
  // Always swallow the key, even when the action declines: <video controls>
  // handles Space and the arrows natively, and letting that through as well
  // would toggle playback twice or seek out from under a line step.
  event.preventDefault();
  STUDY_ACTIONS[action](els);
}

// Review shortcuts (Flashcards view only): Space shows the answer and, once
// it's showing, means "Got it"; 1 Forgot, 2 Got it, 3 Easy.
const GRADE_KEYS = { 1: "again", 2: "good", 3: "easy" };
function handleReviewKeys(event) {
  if (!document.querySelector("#cardsView").classList.contains("active")) return;
  if (document.querySelector("dialog[open]")) return;
  const tag = event.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (event.key === " ") {
    event.preventDefault();
    if (state.showingBack) gradeCard(suggestedGrade() || "good");
    else flipWithTurn(flipReviewCard);
  } else if (GRADE_KEYS[event.key]) {
    gradeCard(GRADE_KEYS[event.key]);
  }
}

function bindDeckEvents() {
  els.newDeck.addEventListener("click", () => {
    els.newDeckForm.hidden = !els.newDeckForm.hidden;
    els.newDeckError.textContent = "";
    if (!els.newDeckForm.hidden) els.newDeckName.focus();
  });
  els.newDeckForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = addDeck(els.newDeckName.value);
    if (result.error) {
      els.newDeckError.textContent = result.error;
      return;
    }
    els.newDeckForm.reset();
    els.newDeckForm.hidden = true;
    setSelectedDeck(result.deck.id);
    renderAll(els);
  });

  els.renameDeck.addEventListener("click", () => {
    const deck = getDeck(state.selectedDeckId);
    if (!deck) return;
    els.renameDeckForm.hidden = false;
    els.renameDeckError.textContent = "";
    els.renameDeckName.value = deck.name;
    els.renameDeckName.focus();
    els.renameDeckName.select();
  });
  els.renameDeckCancel.addEventListener("click", () => {
    els.renameDeckForm.hidden = true;
  });
  els.renameDeckForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = renameDeck(state.selectedDeckId, els.renameDeckName.value);
    if (result.error) {
      els.renameDeckError.textContent = result.error;
      return;
    }
    els.renameDeckForm.hidden = true;
  });

  // "Move into…": the parent choices are the top-level decks that could hold
  // this one — a deck that already has sub-decks can't become one itself.
  els.nestDeck.addEventListener("click", () => {
    const deck = getDeck(state.selectedDeckId);
    if (!deck) return;
    els.nestDeckName.textContent = `"${deck.name}"`;
    els.nestDeckError.textContent = "";
    els.nestDeckParent.textContent = "";
    els.nestDeckParent.append(new Option("the top level (no parent)", ""));
    for (const other of state.decks) {
      if (other.id === deck.id || other.parentId) continue;
      if (validateNesting(state.decks, deck.id, other.id)) continue;
      const selected = other.id === deck.parentId;
      els.nestDeckParent.append(
        new Option(other.name, other.id, selected, selected),
      );
    }
    els.nestDeckDialog.showModal();
  });
  els.nestDeckSave.addEventListener("click", () => {
    const result = nestDeck(state.selectedDeckId, els.nestDeckParent.value);
    if (result.error) {
      els.nestDeckError.textContent = result.error;
      return;
    }
    els.nestDeckDialog.close();
  });

  els.deleteDeck.addEventListener("click", () => {
    const deck = getDeck(state.selectedDeckId);
    if (!deck) return;
    // cardsInDeck rolls sub-decks up, so the count covers the whole group.
    const count = cardsInDeck(deck.id).length;
    const subs = getChildDecks(deck.id).length;
    const holds = [
      count ? `${count} card${count === 1 ? "" : "s"}` : "",
      subs ? `${subs} sub-deck${subs === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    els.deckDeleteText.textContent = holds.length
      ? `Delete "${deck.name}"? It holds ${holds.join(" and ")}.`
      : `Delete the empty deck "${deck.name}"?`;
    els.deckDeleteDialog.showModal();
  });
  els.deckDeleteConfirm.addEventListener("click", () => {
    const mode = els.deckDeleteDialog.querySelector(
      'input[name="deckDeleteMode"]:checked',
    ).value;
    const result = deleteDeck(state.selectedDeckId, mode);
    els.deckDeleteDialog.close();
    if (result.error) showToast(result.error);
  });

  // "Empty this list" deletes exactly what the list is showing — the selected
  // deck, narrowed by the search box — so the confirmation spells out which
  // that is rather than saying "all cards".
  els.emptyCards.addEventListener("click", () => {
    const cards = visibleCards();
    if (!cards.length) {
      showToast("There's nothing in this list to delete.");
      return;
    }
    const count = `${cards.length} card${cards.length === 1 ? "" : "s"}`;
    const query = (state.cardSearch || "").trim();
    const where =
      state.selectedDeckId === "all"
        ? "across every deck"
        : `from "${deckName(state.selectedDeckId)}"`;
    els.emptyCardsText.textContent = query
      ? `Delete the ${count} matching "${query}" ${where}?`
      : `Delete ${count} ${where}?`;
    els.emptyCardsDialog.showModal();
  });
  els.emptyCardsConfirm.addEventListener("click", () => {
    const doomed = visibleCards();
    els.emptyCardsDialog.close();
    const { removed, undo } = removeCards(doomed.map((card) => card.id));
    if (!removed) return;
    showToast(`Deleted ${removed} card${removed === 1 ? "" : "s"}.`, {
      actions: [{ label: "Undo", onClick: undo }],
    });
  });

  els.cardSearch.addEventListener("input", () => {
    setCardSearch(els.cardSearch.value);
    renderCardList(els);
  });

  // Overflow (⋯) menu: <details> handles open/close, but we still need to close
  // it after an action is chosen and when the user clicks away.
  if (els.deckMenu) {
    els.deckMenu.addEventListener("click", (event) => {
      if (event.target.closest("button, .file-button")) els.deckMenu.open = false;
    });
    document.addEventListener("click", (event) => {
      if (els.deckMenu.open && !els.deckMenu.contains(event.target)) {
        els.deckMenu.open = false;
      }
    });
  }

  els.deckSettings.addEventListener("click", () => {
    const deck = getDeck(state.selectedDeckId);
    if (!deck) return;
    els.deckNewPerDay.value = deck.newPerDay ?? DEFAULT_NEW_PER_DAY;
    els.deckReviewsPerDay.value = deck.reviewsPerDay ?? DEFAULT_REVIEWS_PER_DAY;
    els.deckSettingsDialog.showModal();
  });
  els.deckSettingsSave.addEventListener("click", () => {
    const deck = getDeck(state.selectedDeckId);
    if (deck) {
      deck.newPerDay = Math.max(0, Number(els.deckNewPerDay.value) || 0);
      deck.reviewsPerDay = Math.max(0, Number(els.deckReviewsPerDay.value) || 0);
      saveDecks();
      renderAll(els);
    }
    els.deckSettingsDialog.close();
  });
}

function switchView(view) {
  document
    .querySelectorAll(".nav-tab")
    .forEach((button) =>
      button.classList.toggle("active", button.dataset.view === view),
    );
  document.querySelectorAll(".view").forEach((panel) => panel.classList.remove("active"));
  document.querySelector(`#${view}View`).classList.add("active");
  setLastView(view);
  // Settings shows live figures (storage in use, when the last backup ran), so
  // they're read when the tab opens rather than left to go stale in the DOM.
  if (view === "settings") {
    els.backupEnabled.checked = state.backupEnabled;
    els.backupInterval.value = String(state.backupIntervalMin);
    renderDataPanel();
    renderBackupList();
    // The wheel measures itself, and nothing inside a display:none view has a
    // size — so it can only be positioned once the view is actually on screen.
    settingsPages?.reveal();
  }
  // A Recall card's answer box couldn't take focus while the view was hidden.
  if (view === "cards" && !matchMedia("(pointer: coarse)").matches) {
    document.querySelector("#reviewCard .recall-input")?.focus({ preventScroll: true });
  }
}

// Put the UI back the way it was left: the open tab and the two search boxes.
// (The deck filter and translate target restore themselves — they're read from
// state, which loads them.) A stored view with no matching tab (older build,
// hand-edited storage) falls back to Study rather than hiding every panel.
function restoreUiState() {
  const known = [...document.querySelectorAll(".nav-tab")].some(
    (button) => button.dataset.view === state.lastView,
  );
  switchView(known ? state.lastView : "study");
  // Both filters live in the DOM, so put the stored text back in the boxes —
  // renderTranscript/renderCardList read from them. Setting .value fires no
  // input event, so this doesn't loop back through the setters.
  els.searchInput.value = state.transcriptSearch;
  els.cardSearch.value = state.cardSearch;
  // The inline <head> script stamped these so the right tab and settings page
  // painted immediately. The .active classes now agree with them, so drop them
  // and leave styling purely class-driven (keeps :hover and later switches
  // working normally).
  delete document.documentElement.dataset.view;
  delete document.documentElement.dataset.settingsPage;
  // Let things animate again, from the next frame — by which point everything
  // restored above has already been painted in place rather than eased into.
  requestAnimationFrame(() => {
    document.documentElement.classList.remove("booting");
  });
}

function toggleTheme() {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}

// One way in, so the topbar button and the Appearance page can't disagree.
// Each accent scheme carries a dark and a light value, so changing theme also
// changes which colour "the same accent" means.
function setTheme(next, { store = true } = {}) {
  document.documentElement.dataset.theme = next;
  if (store) localStorage.setItem(STORAGE_KEYS.theme, next);
  els.themeToggle.textContent = next === "dark" ? "☾" : "☀";
  els.themeDark.classList.toggle("active", next === "dark");
  els.themeLight.classList.toggle("active", next === "light");
  applyAccent(appliedAccent, next);
  if (accentDial) {
    accentDial.repaint(next);
    paintAccentState();
  }
}

// "Images" swaps the player for instructions on getting a screenshot in. The
// URL box goes with it: a URL imports media, and has nothing to say about an
// image on the clipboard. Clicking Images again — or loading a video — returns.
function setupImagesMode() {
  // The player's own prompt is hidden with a class elsewhere in this file, so
  // this remembers its state rather than guessing it back on the way out.

  // Three things share the player box, and exactly one of them belongs on
  // screen: the video, a loaded image, or the drop zone. Everything that can
  // change which one that is calls this, so they can't disagree.
  const hasImage = () => Boolean(els.imageView.getAttribute("src"));
  const inImagesMode = () => els.imagesMode.getAttribute("aria-pressed") === "true";

  const syncPlayerBox = () => {
    const on = inImagesMode();
    const image = hasImage();
    els.video.hidden = on;
    els.imageView.classList.toggle("hidden", !on || !image);
    els.imagePane.classList.toggle("hidden", !on || image);
    els.imageBrowse.textContent = image ? "Replace image…" : "Choose a file…";
    if (!on || !image) clearHighlight(els);
  };

  const setImagesMode = (on) => {
    els.imagesMode.setAttribute("aria-pressed", String(on));
    els.imagesMode.classList.toggle("active", on);
    els.videoMode.setAttribute("aria-pressed", String(!on));
    els.videoMode.classList.toggle("active", !on);
    // The folder opens a video; in Images mode "Choose a file…" already fills
    // the row and opens the right kind of file.
    els.videoBrowse.hidden = on;
    syncPlayerBox();
    // The URL row stays put and swaps its contents. Hiding the whole row would
    // change the panel's height, which shifts the page — and can take the
    // scrollbar with it.
    els.sourceUrl.hidden = on;
    els.queueUrl.hidden = on;
    els.imageBrowse.hidden = !on;
    if (on) {
      els.emptyPlayer.classList.add("hidden");
    } else {
      // Ask the player whether it has anything loaded rather than restoring a
      // remembered flag. The flag was only ever written on the way *into*
      // Images mode, so it was still `false` for anyone who had never been
      // there — and picking a video fires two change listeners: the first
      // hides this prompt, the second called setImagesMode(false) and put it
      // straight back. It then sat on top of the video swallowing every click,
      // the play button included, which is a hard thing to diagnose because
      // the video is plainly visible underneath it.
      els.emptyPlayer.classList.toggle("hidden", hasVideo());
    }
  };

  // The highlight is drawn in pixels over a scaled picture, so it has to be
  // redrawn whenever that scaling changes — on load, when the natural size is
  // finally known, and on any resize.
  const repaintHighlight = () =>
    paintHighlight(els, state.subtitles[state.activeIndex]);
  els.imageView.addEventListener("load", repaintHighlight);
  addEventListener("resize", () => {
    if (inImagesMode()) repaintHighlight();
  });

  // Video and Images choose a layout, not a file. Picking a file is its own
  // button — the folder beside Import — so going back to the video doesn't
  // ambush you with a file dialog.
  //
  // Choosing one is worth remembering: a reload should reopen the layout that
  // was on screen. Only an existing screenshot session is amended — switching
  // layout is not itself a reason to start storing one.
  const chooseMode = (on) => {
    setImagesMode(on);
    const session = loadSession();
    if (session?.kind !== "image") return;
    session.mode = on ? "image" : "video";
    saveSession(session);
  };

  enterImagesMode = setImagesMode;
  els.videoMode.addEventListener("click", () => chooseMode(false));
  els.imagesMode.addEventListener("click", () => chooseMode(true));
  els.videoBrowse.addEventListener("click", () => els.videoInput.click());
  els.videoInput.addEventListener("change", () => setImagesMode(false));

  // ---- getting an image in: paste, drop, or browse ----

  let reading = false;

  async function readImage(file) {
    if (reading) return;
    if (!file || !file.type.startsWith("image/")) {
      showToast("That isn't an image file.");
      return;
    }
    reading = true;
    setImagesMode(true);
    clearHighlight(els);
    // A data URL rather than an object URL: it draws identically and it is the
    // only form that survives being written to storage, which is what lets a
    // reload put the picture back.
    const dataUrl = await fileAsDataUrl(file).catch(() => null);
    els.imageView.src = dataUrl || URL.createObjectURL(file);
    // Once a picture is on screen the drop zone goes behind it, and the button
    // in the row below becomes the visible way to swap it out — and says so.
    syncPlayerBox();
    // The transcript panel is where the answer will appear, so that is where
    // "working on it" belongs — the import status line lives inside the URL
    // row, which Images mode hides.
    els.transcript.innerHTML = '<p class="muted">Reading the image…</p>';

    try {
      const res = await api("/api/ocr-image", {
        method: "POST",
        // The study language picks the OCR model on the server: Cyrillic,
        // Arabic, Devanagari and others each have their own (ocr_engine.py).
        headers: { "Content-Type": file.type, "X-Stele-Language": state.learningLang || "" },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Server said ${res.status}.`);

      const lines = (data.lines || []).filter((line) => line.text.trim());
      if (!lines.length) {
        els.transcript.innerHTML =
          '<p class="muted">No text found in that image.</p>';
        return;
      }

      // Reuse the transcript wholesale: it already gives us clickable words,
      // saved-word marks, search and Save Line. `start: null` means "no
      // timecode" — an image has no time, and renderTranscript leaves the
      // gutter blank rather than printing 00:00 for every line.
      state.subtitles = lines.map((line, index) => ({
        cueIndex: index + 1,
        start: null,
        end: null,
        text: line.text,
        box: line.box,
        // One box per character, when the recogniser gave them: what lets a
        // selected line highlight its own characters on the picture.
        chars: line.chars || null,
        // Interface furniture the recogniser picked up. Kept in the list so it
        // gets translated too — it's only hidden — but folded away by default.
        chrome: Boolean(line.chrome),
      }));
      state.activeIndex = 0;
      state.showChrome = false;
      // The picture is what's open now, not the saved video that was. Left
      // current, Translate became that video's Update and put its lines back
      // over the picture's, and a card saved from the picture pointed at it.
      state.currentSourceId = null;
      state.wordTimings = [];
      renderVideos();
      syncTranslateButton(els);
      renderAll(els);
      // Lines loaded from a subtitle file get their pronunciation line from
      // loadSubtitles(); these bypass that, so ask for it here or a screenshot
      // would be the one place in the app with no pinyin. Started now so it
      // runs alongside the translation rather than after it…
      const pronunciation = romanizeSubtitles();
      // The point of the feature is the translation, so don't make them ask.
      await runTranslation(els);
      // …but waited for before storing, because what gets stored is what a
      // reload gets back. A cold start makes this the slower of the two, and a
      // reading saved without its pronunciation never gets one: restoreSession
      // hands the lines straight to the transcript.
      await pronunciation;
      // Remember it, the way a URL import remembers its video, so a reload
      // doesn't throw away the reading you were in the middle of.
      rememberImageSession(dataUrl);
    } catch (error) {
      els.transcript.innerHTML = '<p class="muted">Couldn\'t read that image.</p>';
      showToast(error.message || "Couldn't read that image.");
    } finally {
      reading = false;
    }
  }

  els.imageBrowse.addEventListener("click", () => els.imageInput.click());
  els.imageInput.addEventListener("change", () => {
    const file = els.imageInput.files[0];
    els.imageInput.value = "";
    readImage(file);
  });
  els.imagePane.addEventListener("click", () => els.imageInput.click());

  // Drop anywhere on the player, so you don't have to hit the prompt exactly.
  // While a file is over it the drop zone comes *forward* — over a loaded image
  // if there is one — because otherwise you'd be dragging on faith: the zone
  // that would light up is behind the picture.
  const shell = document.querySelector("#playerShell");
  let dragging = false;

  const startDrag = () => {
    if (dragging) return;
    dragging = true;
    els.dropMessage.textContent = hasImage() ? "Drop to replace" : "Drop to read it";
    els.imagePane.classList.remove("hidden");
    els.imagePane.classList.add("dragging");
  };

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    els.imagePane.classList.remove("dragging");
    syncPlayerBox();
  };

  shell.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    startDrag();
  });
  // dragleave also fires when the pointer crosses onto a child element, so the
  // only real departure is one where the new target is outside the player.
  shell.addEventListener("dragleave", (event) => {
    if (event.relatedTarget && shell.contains(event.relatedTarget)) return;
    endDrag();
  });
  shell.addEventListener("drop", (event) => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    endDrag();
    readImage(event.dataTransfer.files[0]);
  });

  // Paste works anywhere in the app — you shouldn't have to click into a
  // panel first to use the clipboard.
  addEventListener("paste", (event) => {
    const item = [...(event.clipboardData?.items || [])].find((entry) =>
      entry.type.startsWith("image/"),
    );
    if (!item) return;
    event.preventDefault();
    readImage(item.getAsFile());
  });

  // Establish the starting state, so the pair shows which layout you're in
  // from the first paint rather than only after the first click.
  setImagesMode(false);
}

// A screenshot big enough to threaten the storage budget is kept out of the
// session; the recognised text still survives, which is the part you were
// reading. Roughly 1.5 MB of base64, well under the ~5 MB localStorage gives us
// and clear of the card store.
const MAX_REMEMBERED_IMAGE = 1_500_000;

// The same bargain for Whisper's word timings (#26). Speech runs to roughly
// four words a second and each costs ~45 bytes of JSON, so an hour of video is
// ~680 KB — a real dent in the same ~5 MB the cards live in. Past this the
// session keeps the transcript, which is the part you were reading, and the
// karaoke highlight falls back to estimating from character counts exactly as
// it does for an imported subtitle track. About 45 minutes' worth.
const MAX_REMEMBERED_WORDS = 12_000;

function fileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function rememberImageSession(dataUrl) {
  saveSession({
    kind: "image",
    // Reading a picture puts you on Images, whatever the last session said.
    mode: "image",
    // Lines carry their text, translation, character boxes and chrome flag, so
    // the transcript comes back whole — highlights and folding included.
    lines: state.subtitles,
    image: dataUrl && dataUrl.length <= MAX_REMEMBERED_IMAGE ? dataUrl : "",
  });
}

// The wheel picks the page; everything inside a page is an ordinary control.
function setupSettings() {
  const showSettingsPage = (id) => {
    for (const page of document.querySelectorAll(".settings-page")) {
      page.classList.toggle("active", page.dataset.page === id);
    }
  };

  // The phone edition keeps the pages that work without a computer, plus its
  // own: the Groq key that transcribes, translates and explains.
  const pages = IS_PHONE
    ? [
        { id: "appearance", label: "Appearance" },
        { id: "data", label: "Your data" },
        { id: "groq", label: "Groq key" },
        { id: "computer", label: "Your computer" },
      ]
    : [
        { id: "appearance", label: "Appearance" },
        { id: "data", label: "Your data" },
        { id: "backups", label: "Automatic backups" },
        { id: "cookies", label: "Importing video" },
        { id: "phone", label: "Use on your phone" },
        { id: "health", label: "What's running" },
      ];
  if (!pages.some((p) => p.id === state.settingsPage)) state.settingsPage = "appearance";
  settingsPages = createWheel(
    els.settingsWheel,
    pages,
    (entry) => {
      showSettingsPage(entry.id);
      setSettingsPage(entry.id);
      // Asked for on arrival rather than at boot: it spawns a Python process
      // to find out, and most visits to Settings are for something else.
      if (entry.id === "health") renderHealth(els);
      if (entry.id === "phone") renderPhoneSettings();
      if (entry.id === "groq") renderGroqSettings();
      if (entry.id === "computer") renderComputerSettings();
    },
    { startAt: state.settingsPage },
  );
  // createWheel deliberately doesn't fire onSelect for its starting row, so
  // the markup (which hard-codes Appearance) is brought into line here.
  showSettingsPage(state.settingsPage);
  if (state.settingsPage === "health") renderHealth(els);
  if (state.settingsPage === "phone") renderPhoneSettings();
  if (state.settingsPage === "groq") renderGroqSettings();
  if (state.settingsPage === "computer") renderComputerSettings();
  document.querySelector("#computerCheck")?.addEventListener("click", renderComputerSettings);
  document.querySelector("#computerUnlink")?.addEventListener("click", async () => {
    if (!confirm("Unlink your computer? Videos already on this phone stay; new links can't be imported until you link it again.")) return;
    await api("/api/link", { method: "DELETE" });
    markLinked(false);
    renderComputerSettings();
  });
  document.querySelector("#groqSetup")?.addEventListener("click", async () => {
    await openLlmSetup();
  });

  // The point of "Check again" is to see a fix take effect, so it must ignore
  // the cached answer — which means a real wait, which means saying so.
  els.healthRefresh?.addEventListener("click", async () => {
    els.healthRefresh.disabled = true;
    try {
      await renderHealth(els, { force: true, status: els.healthStatus });
    } finally {
      els.healthRefresh.disabled = false;
    }
  });

  accentDial = createAccentDial({
    dial: els.accentDial,
    face: els.accentFace,
    hub: els.accentHub,
    onPreview: paintAccentState,
  });
  accentDial.show(appliedAccent, document.documentElement.dataset.theme);

  els.applyAccent.addEventListener("click", () => {
    appliedAccent = accentDial.scheme().id;
    storeAccent(appliedAccent);
    applyAccent(appliedAccent, document.documentElement.dataset.theme);
    paintAccentState();
  });
  els.themeDark.addEventListener("click", () => setTheme("dark"));
  els.themeLight.addEventListener("click", () => setTheme("light"));
  els.tonesOn.addEventListener("click", () => setToneColours(true));
  els.tonesOff.addEventListener("click", () => setToneColours(false));
  setToneColours(document.documentElement.dataset.tones !== "off", { store: false });
}

// Pinyin tone colours on or off. An attribute on <html> rather than a
// re-render: the classes are always there, and CSS decides whether they show.
function setToneColours(on, { store = true } = {}) {
  if (on) delete document.documentElement.dataset.tones;
  else document.documentElement.dataset.tones = "off";
  if (store) {
    try {
      localStorage.setItem(STORAGE_KEYS.toneColours, on ? "on" : "off");
    } catch {
      // storage unavailable — the choice lasts until reload
    }
  }
  els.tonesOn.classList.toggle("active", on);
  els.tonesOff.classList.toggle("active", !on);
}

// Turning the dial repaints Settings alone, so a colour can be judged against
// real controls before the rest of the app commits to it.
function paintAccentState() {
  const scheme = accentDial.scheme();
  const settled = scheme.id === appliedAccent;
  els.accentName.textContent = scheme.name;
  els.accentNote.textContent = accentNote(scheme);
  els.accentBay.classList.toggle("previewing", !settled);
  els.accentPill.textContent = settled ? "In use everywhere" : "Preview only";
  els.accentPill.classList.toggle("settled", settled);
  els.applyAccent.disabled = settled;
  els.applyAccent.textContent = settled
    ? "Already in use"
    : "Use this everywhere";
  if (settled) {
    els.settingsLayout.style.removeProperty("--accent");
  } else {
    els.settingsLayout.style.setProperty(
      "--accent",
      accentFor(scheme.id, document.documentElement.dataset.theme),
    );
  }
}

// Whether the player has anything loaded. `src` is empty until something is
// assigned; `currentSrc` covers a source set by the browser's own restore.
function hasVideo() {
  return Boolean(els.video.currentSrc || els.video.getAttribute("src"));
}

// The file chosen with the folder button, while it's what's playing:
// { file, sourceId } — sourceId once it's been sent to be transcribed.
let localFile = null;

// What the transcript pane says over a chosen file (#99): that it has no
// subtitles yet and can be transcribed, that it's on its way, or why it
// couldn't be. Hidden for anything else.
function showLocalFileNote(stage, error = "") {
  const name = localFile?.file?.name || "This file";
  els.localFileNote.hidden = !stage;
  if (!stage) return;
  els.transcribeFile.hidden = stage === "queued";
  els.transcribeFile.textContent = stage === "failed" ? "Try again" : "Transcribe it";
  els.localFileText.textContent =
    stage === "queued"
      ? `Transcribing “${name}” — keep watching; subtitles appear here when it’s done.`
      : stage === "failed"
        ? `Couldn’t transcribe “${name}”: ${error || "the import failed."}`
        : `“${name}” has no subtitles yet. Stele can listen to it and write them — a few minutes, depending on its length.`;
}

function handleVideoInput(event) {
  const file = event.target.files[0];
  if (!file) return;
  // The same file can be chosen again later (to try again after a reload).
  event.target.value = "";
  els.video.src = URL.createObjectURL(file);
  els.emptyPlayer.classList.add("hidden");
  // Whisper's word timings describe the video they were transcribed from, and
  // this is a different one (#26). Left in place they are applied to whatever
  // transcript is still on screen, and the karaoke highlight jumps around a
  // line to the rhythm of a video that is no longer playing. No timings means
  // the highlight estimates, which is the right answer for a file the app has
  // never transcribed.
  state.wordTimings = [];
  // A local file isn't a library source; cards made from it carry no link.
  state.currentSourceId = null;
  renderVideos();
  syncTranslateButton(els);
  // A blob video can't be brought back after a reload, so drop any saved
  // import session — otherwise a refresh would resurrect the old imported
  // transcript over this local video.
  clearSession();
  // The transcript on screen belonged to another video, which read as
  // "the subtitles are out of sync" (#99). Clear it, and offer to transcribe.
  setProvisional(false);
  loadSubtitles("", "");
  localFile = { file, sourceId: null };
  showLocalFileNote("offer");
}

// On startup, bring back the last imported video and its real subtitles rather
// than the sample, so a reload — or a browser tab-restore that keeps the video
// element alive — doesn't leave a live video sitting over the sample
// transcript. Falls back to the sample when there's no resumable session or the
// source's video is gone.
function restoreSession() {
  const session = loadSession();

  // A screenshot session comes back straight from what was stored: there is no
  // source to look up and nothing to re-recognise, so the reading is where you
  // left it rather than back at the sample lesson.
  if (session?.kind === "image" && Array.isArray(session.lines) && session.lines.length) {
    state.subtitles = session.lines;
    state.activeIndex = 0;
    state.showChrome = false;
    if (session.image) els.imageView.src = session.image;
    // Come back to the layout that was on screen, not to the one that happened
    // to store the reading: a screenshot whose reader had switched to Video
    // reopened on Images, which looks like the tab ignoring you. The lines and
    // the picture are kept either way, so switching back still has both.
    // Only claim the picture is there when it actually is; a screenshot too
    // large to store leaves the text and an empty drop zone.
    enterImagesMode?.(session.mode !== "video");
    renderAll(els);
    // A reading stored before its pronunciation arrived comes back without it,
    // and nothing here would ever ask again — the video path re-romanizes
    // through loadSubtitles, this one returns straight to the transcript. So a
    // screenshot could lose its pinyin permanently, and with it the word
    // boundaries that ride along, leaving the transcript split per character.
    // Ask again when it's missing; the answer is cached and the call is cheap.
    if (state.subtitles.some((line) => !line.tokens?.length)) romanizeSubtitles();
    return;
  }

  const source =
    session && state.sources.find((s) => s.id === session.sourceId);
  if (!source || !source.videoUrl) {
    loadSubtitles(sampleOriginal, sampleTranslation);
    return;
  }
  els.video.src = source.videoUrl;
  els.emptyPlayer.classList.add("hidden");
  els.video.addEventListener(
    "error",
    () => {
      showToast("The saved video is gone — re-import the URL to restore it.");
      clearSession();
    },
    { once: true },
  );
  // Resume where playback left off (see persistPlaybackTime).
  if (session.time) {
    els.video.addEventListener(
      "loadedmetadata",
      () => {
        els.video.currentTime = session.time;
      },
      { once: true },
    );
  }
  state.currentSourceId = source.id;
  syncTranslateButton(els);
  if (session.learningLang) {
    state.learningLang = session.learningLang;
    syncTranslateLangs(els);
  }
  loadSubtitles(session.original || "", session.translation || "");
  // Sessions written before #26 have no words; the highlight estimates instead.
  state.wordTimings = Array.isArray(session.words) ? session.words : [];
}

// Persist playback position so a reload resumes where you left off. Written on
// pause and when the tab is hidden (covers reloads and browser tab-discards)
// rather than on every timeupdate, to avoid hammering localStorage. Only the
// currently loaded import owns the saved session, so guard on the source id.
function persistPlaybackTime() {
  rememberPosition();
  const session = loadSession();
  if (!session || session.sourceId !== state.currentSourceId) return;
  session.time = els.video.currentTime || 0;
  saveSession(session);
}

// Where the open video is, kept on its entry in the Videos list, so switching
// back to it resumes there.
function rememberPosition() {
  const source = state.sources.find((s) => s.id === state.currentSourceId);
  if (!source || !els.video.getAttribute("src")) return;
  source.lastTime = els.video.currentTime || 0;
  saveSources();
}

// Paste box → queue (videos.mjs). One link or many.
function addLinks() {
  const added = enqueue(els.sourceUrl.value);
  if (!added) {
    setSourceStatus("Paste a link that starts with http:// or https://.", els);
    return;
  }
  els.sourceUrl.value = "";
  setSourceStatus(
    added === 1 ? "Added to the queue." : `Added ${added} videos to the queue.`,
    els,
  );
}

// Delete videos from the Videos list — one from its row's button, or every
// ticked one at once: each one's entry, saved subtitles and downloaded video.
// Cards made from them stay — words, meanings, review history — and only lose
// their Replay, which the one confirmation says before anything goes. A video
// the server couldn't delete stays in the list (and stays ticked), and the
// rest still go.
async function deleteSources(sources) {
  const many = sources.length > 1;
  const ids = new Set(sources.map((s) => s.id));
  const cards = state.cards.filter((card) => ids.has(card.sourceId)).length;
  const what = many ? `${sources.length} videos` : `“${sources[0].title || sources[0].url}”`;
  const note = cards
    ? `\n\n${cards === 1 ? "1 flashcard comes" : `${cards} flashcards come`} from ${many ? "them" : "it"}. ${cards === 1 ? "It stays" : "They stay"}, but without “Replay video”.`
    : "";
  if (!confirm(`Delete ${what}?\n\n${many ? "Their" : "Its"} saved subtitles and downloaded ${many ? "videos are" : "video is"} removed from this computer.${note}`)) {
    return;
  }
  const deleted = [];
  for (const source of sources) {
    const id = storedId(source);
    if (id) {
      const res = await api(`/api/library/${id}`, { method: "DELETE" }).catch(() => null);
      if (!res?.ok) continue;
    }
    deleted.push(source);
  }
  if (deleted.some((s) => s.id === state.currentSourceId)) {
    // It was on screen: clear the player and go back to the sample lesson,
    // and forget it as the session a reload would bring back.
    state.currentSourceId = null;
    els.video.removeAttribute("src");
    els.video.load();
    els.emptyPlayer.classList.remove("hidden");
    state.wordTimings = [];
    clearSession();
    loadSubtitles(sampleOriginal, sampleTranslation);
  }
  const gone = new Set(deleted);
  state.sources = state.sources.filter((s) => !gone.has(s));
  saveSources();
  renderVideos();
  renderAll(els);
  const failed = sources.length - deleted.length;
  if (!deleted.length) {
    showToast("Couldn't delete — the server didn't answer. Nothing was removed.");
  } else if (failed) {
    showToast(`Deleted ${deleted.length} of ${sources.length} videos. The rest are still listed — the server didn't answer.`);
  } else {
    showToast(many ? `Deleted ${deleted.length} videos.` : `Deleted “${deleted[0].title || deleted[0].url}”.`);
  }
}

// Open a video from the Videos list: its stored video in the player and its
// saved transcript (server/library.mjs), resuming where it was left — or at
// `at`, for a card's Replay. Nothing is imported again.
async function openSource(source, { at = null, play = false } = {}) {
  if (!source?.libraryId) return false;
  rememberPosition();
  let entry;
  try {
    const res = await api(`/api/library/${source.libraryId}`);
    entry = await res.json();
    if (!res.ok) throw new Error(entry.error || "Couldn't open that video.");
  } catch (err) {
    showToast(err.message);
    return false;
  }
  switchView("study");
  enterImagesMode?.(false);
  const start = at ?? source.lastTime ?? 0;
  if (entry.videoUrl) {
    els.video.src = entry.videoUrl;
    els.emptyPlayer.classList.add("hidden");
    els.video.addEventListener(
      "loadedmetadata",
      () => {
        els.video.currentTime = start;
        if (play) els.video.play()?.catch(() => {});
      },
      { once: true },
    );
    els.video.addEventListener(
      "error",
      () => showToast("This video isn't stored anymore — import it again to watch. Its subtitles are still here."),
      { once: true },
    );
  }
  state.currentSourceId = source.id;
  setProvisional(false);
  localFile = null;
  showLocalFileNote(null);
  // The language before the lines: loading them draws the transcript and
  // asks for its reading and word cut, and a German video drawn as the
  // default "zh" was cut as Chinese, with its words marked as Chinese ones.
  if (entry.language) {
    const lang = entry.language.toLowerCase();
    state.learningLang = lang === "chinese" ? "zh" : lang;
    syncTranslateLangs(els, entry.translationLanguage || "");
  }
  loadSubtitles(entry.subtitles || "", entry.translation || "");
  state.wordTimings = Array.isArray(entry.words) ? entry.words : [];
  // The session is what a reload brings back (restoreSession).
  saveSession({
    sourceId: source.id,
    original: entry.subtitles || "",
    translation: entry.translation || "",
    learningLang: state.learningLang,
    words: state.wordTimings.length <= MAX_REMEMBERED_WORDS ? state.wordTimings : [],
    time: start,
  });
  renderVideos();
  return true;
}

// "Find each word in its video": every card with a stored video, placed by
// listening to it (cardlocate.mjs). A video heard before answers at once; one
// that hasn't been takes about as long as transcribing it, so say how far in.
let locating = false;
async function locateAllWords() {
  if (locating) return;
  const groups = groupByVideo(state.cards, state.sources);
  const cards = [...groups.values()].flat();
  if (!cards.length) {
    showToast("No cards have a stored video to listen to.");
    return;
  }
  locating = true;
  els.locateWords.disabled = true;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  try {
    const totals = await locateCards(cards, state.sources, {
      onVideo: (done, total) =>
        showToast(
          done < total
            ? `Finding words in video ${done + 1} of ${total}… the first time takes a minute or two.`
            : "Finding words…",
          { duration: 600_000 },
        ),
    });
    saveCards();
    renderAll(els);
    const parts = [`Found ${plural(totals.found, "word", "words")} in their videos`];
    if (totals.missed) parts.push(`${plural(totals.missed, "card", "cards")} not found — kept their time`);
    if (totals.gone) parts.push(`${plural(totals.gone, "card's video is", "cards' videos are")} no longer stored`);
    if (totals.failed) parts.push(`${plural(totals.failed, "card", "cards")} couldn't be checked`);
    showToast(parts.join(" · ") + ".");
  } finally {
    locating = false;
    els.locateWords.disabled = false;
  }
}

// On startup: a card with no meaning or reading gets the dictionary's, and
// one whose reading is none of the word's dictionary readings gets fixed
// (cardrepair.mjs). Quiet unless something changed.
let repairing = false;
async function repairCardsQuietly() {
  if (repairing) return;
  repairing = true;
  try {
    await repairOnce();
    await fillSentences(state.cards, {
      post: (body) =>
        api("/api/sentences", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }).then((res) => (res.ok ? res.json() : null)),
      known: [...state.knownWords, ...state.cards.map((card) => card.word)],
      onChange: () => saveCards(),
    });
  } finally {
    repairing = false;
  }
}
async function repairOnce() {
  const transcriptOf = async (source) => {
    const id = storedId(source);
    if (!id) return null;
    const res = await api(`/api/library/${id}`);
    if (!res.ok) return null;
    const entry = await res.json();
    return { subtitles: entry.subtitles || "", translation: entry.translation || "" };
  };
  const relinked = await relinkCards(state.cards, state.sources, transcriptOf);
  const fillMeaning = meaningLanguage(state.learningLang, state.translateTo) === "en";
  const before = new Map(state.cards.map((card) => [card.id, JSON.stringify(card)]));
  await repairCards(state.cards, { fillMeaning });
  await completeSentences(state.cards, state.sources, transcriptOf, {
    sample: { subtitles: sampleOriginal, translation: sampleTranslation },
    lang: state.learningLang,
  });
  // Counted once per card, whichever fixes it had: to the reader they're the
  // same kind of fix. (sentenceChecked alone isn't one.)
  const changed = state.cards.filter((card) => {
    const was = before.get(card.id);
    if (!was) return false;
    const { sentenceChecked: _a, ...now } = card;
    const { sentenceChecked: _b, ...then } = JSON.parse(was);
    return JSON.stringify(now) !== JSON.stringify(then);
  }).length;
  const marked = state.cards.some((card) => card.sentenceChecked && !JSON.parse(before.get(card.id) || "{}").sentenceChecked);
  if (marked && !changed && !relinked) saveCards();
  if (!changed && !relinked) return;
  saveCards();
  renderAll(els);
  if (relinked && !IS_PHONE) locateUncheckedCards();
  const said = [];
  if (relinked) {
    said.push(relinked === 1
      ? "Found 1 card's video again — it had been deleted and imported again."
      : `Found ${relinked} cards' video again — it had been deleted and imported again.`);
  }
  if (changed) {
    said.push(changed === 1
      ? "Filled in what 1 card was missing (its meaning, reading or sentence)."
      : `Filled in what ${changed} cards were missing (meanings, readings or sentences).`);
  }
  showToast(said.join(" "));
}

// On startup: cards that have never been checked — every card made before
// locating existed, many with the wrong line's time — are placed quietly, so
// Replay lands on the word without the reader having to ask. Each card is
// checked once (locatedAt); a video already heard answers at once, one that
// hasn't is listened to in the background, one at a time.
async function locateUncheckedCards() {
  const unchecked = state.cards.filter((card) => !card.locatedAt);
  if (!unchecked.length || locating) return;
  locating = true;
  try {
    const { found } = await locateCards(unchecked, state.sources);
    saveCards();
    if (found) {
      renderAll(els);
      showToast(
        found === 1
          ? "Found 1 card's word in its video — Replay now lands on it."
          : `Found ${found} cards' words in their videos — Replay now lands on them.`,
      );
    }
  } finally {
    locating = false;
  }
}

// Jump back to the moment a card came from: seek if the source is already
// open, otherwise open it from the library — video and subtitles — first.
function jumpToSource(sourceId, time) {
  const source = state.sources.find((s) => s.id === sourceId);
  if (!source) {
    showToast("That source isn't loaded any more.");
    return;
  }
  switchView("study");
  const seek = () => {
    els.video.currentTime = time || 0;
    els.video.play()?.catch(() => {});
  };
  if (state.currentSourceId === sourceId && els.video.src) {
    seek();
    return;
  }
  // A video in the library opens with its subtitles, at the card's moment.
  if (source.libraryId) {
    openSource(source, { at: time || 0, play: true });
    return;
  }
  if (source.videoUrl) {
    els.video.src = source.videoUrl;
    els.emptyPlayer.classList.add("hidden");
    els.video.addEventListener("loadedmetadata", seek, { once: true });
    els.video.addEventListener(
      "error",
      () => showToast("The downloaded video is gone — re-import the URL to restore it."),
      { once: true },
    );
    state.currentSourceId = sourceId;
    setSourceStatus(
      `Loaded “${source.title || source.url}” — re-import the URL to restore its subtitles.`,
      els,
    );
    return;
  }
  showToast("Re-import this source to load its video.");
}



// Mark the transcript as still-being-decoded, or clear the mark.
//
// These lines are real Whisper output, but they have not been merged with the
// on-screen captions, refined, or converted to Traditional — all of which can
// change them — so the reader is told rather than left to notice text shifting
// under them. Saving a card from a line that is about to be rewritten is the
// specific mistake this prevents.
function setProvisional(on, note = "Still transcribing — these lines aren't final yet.") {
  els.transcript.classList.toggle("provisional", on);
  els.provisionalNote.hidden = !on;
  if (on) els.provisionalNote.textContent = note;
}


function setCookieMode(mode) {
  els.cookieModeNone.classList.toggle("active", mode === "none");
  els.cookieModeBrowser.classList.toggle("active", mode === "browser");
  els.cookieModeFile.classList.toggle("active", mode === "file");
  els.cookieBrowserSection.style.display = mode === "browser" ? "" : "none";
  els.cookieFileSection.style.display = mode === "file" ? "" : "none";
  els.cookieStatus.textContent = "";
}

// The server never sends a saved cookie file back, only that one exists and
// how many cookies it holds; the box is for pasting a replacement.
function showCookieFile(data) {
  const saved = Boolean(data?.hasFile);
  els.cookieFileState.hidden = !saved;
  els.removeCookieFile.hidden = !saved;
  els.cookieFileState.textContent = saved
    ? `A cookie file is saved (${data.cookieCount} cookie${data.cookieCount === 1 ? "" : "s"}). Paste a new one to replace it.`
    : "";
  els.cookiesTxt.placeholder = saved ? "Paste a replacement cookies.txt" : "# Netscape HTTP Cookie File";
}

async function loadCookieSettings() {
  try {
    const res = await api("/api/cookies");
    const data = await res.json();
    setCookieMode(data.mode || "none");
    if (data.browser) els.cookieBrowser.value = data.browser;
    showCookieFile(data);
  } catch {
    // server unavailable — leave defaults
  }
}

async function postCookies(body) {
  const res = await api("/api/cookies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Save failed");
  return data;
}

async function removeCookieFile() {
  if (!confirm("Remove the saved cookie file?")) return;
  try {
    const data = await postCookies({ mode: "none", removeFile: true });
    setCookieMode(data.mode || "none");
    showCookieFile(data);
    els.cookieStatus.textContent = "Removed.";
  } catch (err) {
    els.cookieStatus.textContent = err.message;
  }
}

async function saveCookieSettings() {
  const mode = els.cookieModeBrowser.classList.contains("active")
    ? "browser"
    : els.cookieModeFile.classList.contains("active")
      ? "file"
      : "none";

  const body = { mode };
  if (mode === "browser") body.browser = els.cookieBrowser.value.trim();
  if (mode === "file") body.cookiesTxt = els.cookiesTxt.value;

  try {
    const data = await postCookies(body);
    els.cookiesTxt.value = "";
    showCookieFile(data);
    els.cookieStatus.textContent = "Saved.";
  } catch (err) {
    els.cookieStatus.textContent = err.message;
  }
}

// Started last, not from the middle of the file. Functions hoist but `const`s
// don't: opening straight into Settings called renderDataPanel() before
// ESTIMATED_QUOTA below had been evaluated, which threw and left the rest of
// init — including the first-paint cleanup — unrun.
init();
// Settings → Groq key (phone edition): whether a key is set, and the button
// that opens the same setup dialog the first visit shows.
async function renderGroqSettings() {
  const out = document.querySelector("#groqState");
  if (!out) return;
  const status = await api("/api/llm").then((r) => r.json()).catch(() => null);
  out.textContent = status?.configured
    ? `A Groq key ending ${status.keyHint.replace("…", "")} is set. Videos are transcribed and translated, and words explained, with it.`
    : "No key yet. Without one, Stele can't make subtitles, and words get dictionary meanings only.";
}

// The phone edition's link to a computer (phone/remote.mjs).
async function renderComputerSettings() {
  const out = document.querySelector("#computerState");
  if (!out) return;
  out.textContent = "Checking…";
  const status = await api("/api/link").then((r) => r.json()).catch(() => null);
  const linked = Boolean(status?.linked);
  document.querySelector("#computerUnlink").hidden = !linked;
  document.querySelector("#computerHowTo").hidden = linked && status.reachable;
  const host = linked ? new URL(status.url).hostname : "";
  out.textContent = !linked
    ? "Not linked. Links can't be imported; videos from this phone still can."
    : status.reachable
      ? `Linked to ${status.name || host}. Paste a video link on Home to import it.`
      : `Linked to ${host}, which doesn't answer right now. ${status.error || ""}`.trim();
}

// Listening for each card's word needs Whisper on a computer (locate.py).
if (!IS_PHONE) setTimeout(locateUncheckedCards, 2000);
setTimeout(repairCardsQuietly, 2500);
