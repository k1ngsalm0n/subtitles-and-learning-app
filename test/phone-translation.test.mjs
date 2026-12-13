import test from "node:test";
import assert from "node:assert/strict";

import { languageTag, nativeName, targetsFor, pairLabel } from "../public/js/phone/translation.mjs";
import { LANGUAGES } from "../public/js/languages.mjs";

test("the player's button names each language in its own script", () => {
  assert.equal(pairLabel("es", "en"), "ES → EN");
  assert.equal(pairLabel("zh", "en"), "中 → EN");
  assert.equal(pairLabel("fr", "zh"), "FR → 中");
  assert.equal(languageTag("ja"), "日");
  assert.equal(languageTag("ko"), "한");
  assert.equal(languageTag("zh-Hant"), "中");
  // Not known yet: no guess.
  assert.equal(languageTag(""), "…");
  assert.equal(languageTag("auto"), "…");
});

test("the list names every language as its speakers do", () => {
  for (const lang of LANGUAGES) assert.ok(nativeName(lang.code, lang.name), lang.code);
  assert.equal(nativeName("zh", "Chinese"), "中文");
  assert.equal(nativeName("es", "Spanish"), "Español");
  assert.equal(nativeName("de", "German"), "Deutsch");
  // Outside the six, the engine's own name for it, capitalised.
  assert.equal(nativeName("it", "Italian"), "Italiano");
  // A code nothing knows falls back to the English name.
  assert.equal(nativeName("qqq", "Nowhere"), "Nowhere");
});

test("a video is never offered a translation into its own language", () => {
  const codes = targetsFor(LANGUAGES, "es").map((l) => l.code);
  assert.ok(!codes.includes("es"));
  assert.ok(codes.includes("zh") && codes.includes("en"));
  assert.equal(targetsFor(LANGUAGES, "").length, LANGUAGES.length);
});
