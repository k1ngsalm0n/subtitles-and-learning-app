import { state, deckName } from "./state.mjs";
import { paintHighlight } from "./imagehighlight.mjs";
import { getTranslation } from "./subtitle.mjs";
import { addCard } from "./flashcards.mjs";
import { showToast } from "./toast.mjs";
import { stepIndex } from "./shortcuts.mjs";
import {
  renderTranscript,
  setActiveLine,
  scrollActiveLineIntoView,
  resumeFollow,
} from "./ui.mjs";

// Tracks the active A–B loop, if any: { index, listener }. Only ever one.
let activeLoop = null;

function stopLoop(els) {
  if (!activeLoop) return;
  els.video.removeEventListener("timeupdate", activeLoop.listener);
  activeLoop = null;
  if (els.loopLine) {
    els.loopLine.classList.remove("active");
    els.loopLine.setAttribute("aria-pressed", "false");
  }
}

// Playback this far past a looping line's end is the loop's moment to rewind,
// not a move to the next line. timeupdate fires about every 250 ms, so the
// overshoot is small; a reader who really leaves the line clicks another one
// or steps with the arrows, and activateLine ends the loop for that.
const LOOP_OVERSHOOT = 1.5;

export function syncToVideo(els) {
  const time = els.video.currentTime;
  // The loop's own listener and this one both run on timeupdate. When the next
  // line starts exactly where the looping one ends — most lines in a song —
  // this one used to see "a new line" first and cancel the loop, so Loop Line
  // seemed to do nothing on some lines and work on others.
  if (activeLoop) {
    const looping = state.subtitles[activeLoop.index];
    if (looping && time >= looping.end && time < looping.end + LOOP_OVERSHOOT) {
      els.video.currentTime = looping.start;
      return;
    }
  }
  const index = state.subtitles.findIndex(
    (line) => time >= line.start && time < line.end,
  );
  if (index !== -1 && index !== state.activeIndex) {
    if (activeLoop && activeLoop.index !== index) stopLoop(els);
    state.activeIndex = index;
    setActiveLine(els);
    // Playback moved to a new line — bring it to the top of the transcript so
    // the karaoke highlight is the first thing on screen.
    scrollActiveLineIntoView(els);
  }
}

export function activateLine(index, seek, els) {
  if (activeLoop && activeLoop.index !== index) stopLoop(els);
  state.activeIndex = index;
  if (seek && Number.isFinite(state.subtitles[index]?.start)) {
    els.video.currentTime = state.subtitles[index].start;
  }
  // A video seeks to the moment the line was said; an image has no time, so
  // the equivalent is showing where on the page it was read from.
  paintHighlight(els, state.subtitles[index]);
  setActiveLine(els);
  // Picking a line says where you want to be, so stop holding the transcript
  // wherever you had scrolled to...
  resumeFollow();
  // ...and bring it to the top, like every other way of reaching a line.
  // Without this, choosing a line didn't move the transcript at all: it just
  // marked whichever row you clicked, so clicking the line below the current
  // one left it sitting second while the one before it had been first.
  scrollActiveLineIntoView(els);
}

// Step to the neighbouring line and seek there. Keyboard-driven line changes
// can land off-screen — a click can't, since you had to see the line to click
// it — so this scrolls the transcript too.
export function stepLine(delta, els) {
  const next = stepIndex(state.activeIndex, delta, state.subtitles.length);
  if (next === -1) return false;
  activateLine(next, true, els);
  return true;
}

// Play/pause the reader's video. A screenshot session has subtitles but no
// video, and asking a source-less <video> to play throws, so say so instead.
export function togglePlayback(els) {
  const video = els.video;
  if (!video || !(video.currentSrc || video.getAttribute("src"))) return false;
  if (video.paused) video.play()?.catch(() => {});
  else video.pause();
  return true;
}

export function loopActiveLine(els) {
  // Clicking while this line is already looping toggles the loop off.
  if (activeLoop && activeLoop.index === state.activeIndex) {
    stopLoop(els);
    return;
  }
  // Switching to a different line: tear down any prior loop first.
  stopLoop(els);

  const index = state.activeIndex;
  const line = state.subtitles[index];
  if (!line) return;

  els.video.currentTime = line.start;
  els.video.play()?.catch(() => {});

  // One managed listener that loops continuously until toggled off
  // (or until the active line changes, handled by syncToVideo/activateLine).
  const listener = () => {
    if (els.video.currentTime >= line.end) {
      els.video.currentTime = line.start;
    }
  };
  els.video.addEventListener("timeupdate", listener);
  activeLoop = { index, listener };

  if (els.loopLine) {
    els.loopLine.classList.add("active");
    els.loopLine.setAttribute("aria-pressed", "true");
  }
}

// Whole-line save goes through the same card system as everything else:
// default template, last-used deck, and a link back to this video moment.
export function saveActiveLine(els) {
  const line = state.subtitles[state.activeIndex];
  if (!line) return;
  const result = addCard({
    word: line.text,
    translation: getTranslation(line),
    example: line.text,
    sourceId: state.currentSourceId,
    sourceTime: line.start,
    sourceEnd: line.end,
  });
  showToast(
    result.error ? result.error : `Saved the line to ${deckName(result.card.deckId)}.`,
  );
}
