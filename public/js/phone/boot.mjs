// Imported first by main.mjs: on the phone edition, every /api/… request is
// answered inside the page from here on. It has to come before any module
// that asks the server something as it loads (tts.mjs asks for voices).
import { IS_PHONE } from "../edition.mjs";
import { useEngine } from "../backend.mjs";
import { createEngine } from "./engine.mjs";
import { indexedDbStore, memoryStore, localSettings } from "./store.mjs";
import { localComputer, readLinkHash } from "./remote.mjs";
import { nativeYtdlp } from "./native.mjs";
import { setupPhoneShell } from "./shell.mjs";

// True when this visit came from the computer's "Phone edition" QR code;
// main.mjs says so once the page is up.
export let linkedJustNow = false;

// <html data-linked="yes"> shows the link box (index.html, "Editions"): a
// linked computer, or the Android app's own yt-dlp, can import links.
export function markLinked(linked) {
  if (linked) document.documentElement.dataset.linked = "yes";
  else delete document.documentElement.dataset.linked;
}

if (IS_PHONE) {
  const computer = localComputer();
  const offered = readLinkHash(location.hash);
  if (offered) {
    computer.set(offered);
    linkedJustNow = true;
    // The token stays out of the address bar, history and any shared link.
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  let phone;
  const native = () => (phone === undefined ? (phone = nativeYtdlp()) : phone);
  markLinked(Boolean(computer.get()) || Boolean(native()));
  useEngine(
    createEngine({
      store: globalThis.indexedDB ? indexedDbStore() : memoryStore(),
      settings: localSettings(),
      computer,
      native,
    }),
  );
  setupPhoneShell();
}
