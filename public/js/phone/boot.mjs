// Imported first by main.mjs: on the phone edition, every /api/… request is
// answered inside the page from here on. It has to come before any module
// that asks the server something as it loads (tts.mjs asks for voices).
import { IS_PHONE } from "../edition.mjs";
import { useEngine } from "../backend.mjs";
import { createEngine } from "./engine.mjs";
import { indexedDbStore, memoryStore, localSettings } from "./store.mjs";
import { linkOffer, localComputer, readLinkHash } from "./remote.mjs";
import { setupPhoneShell } from "./shell.mjs";

// True when this visit came from the computer's "Phone edition" QR code;
// main.mjs says so once the page is up.
export let linkedJustNow = false;

// The offer, when this visit linked a browser on Android: main.mjs offers to
// hand it on to the Stele app (a QR code opens in the browser, not the app).
export let offerForApp = "";

const JUST_LINKED = "stele.phone.linkedJustNow";

// <html data-linked="yes"> shows the link box (index.html, "Editions").
export function markLinked(linked) {
  if (linked) document.documentElement.dataset.linked = "yes";
  else delete document.documentElement.dataset.linked;
}

if (IS_PHONE) {
  const computer = localComputer();
  const takeOffer = () => {
    const offered = readLinkHash(location.hash);
    if (!offered) return false;
    if (!globalThis.SteleAndroid && /Android/i.test(navigator.userAgent)) offerForApp = linkOffer(location.hash);
    computer.set(offered);
    // The token stays out of the address bar, history and any shared link.
    history.replaceState(history.state, "", location.pathname + location.search);
    return true;
  };
  linkedJustNow = takeOffer();
  try {
    if (sessionStorage.getItem(JUST_LINKED)) linkedJustNow = true;
    sessionStorage.removeItem(JUST_LINKED);
  } catch {}
  // The Android app, already open, is handed a link by changing the hash
  // (MainActivity.onNewIntent): start again linked.
  addEventListener("hashchange", () => {
    if (!takeOffer()) return;
    try {
      sessionStorage.setItem(JUST_LINKED, "1");
    } catch {}
    location.reload();
  });
  markLinked(Boolean(computer.get()));
  useEngine(
    createEngine({
      store: globalThis.indexedDB ? indexedDbStore() : memoryStore(),
      settings: localSettings(),
      computer,
    }),
  );
  setupPhoneShell();
}
