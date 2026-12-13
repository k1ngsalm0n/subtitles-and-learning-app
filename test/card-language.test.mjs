import test from "node:test";
import assert from "node:assert/strict";
import { state, cardsInDeck, getReviewQueue, studyCards, inCardLanguage } from "../public/js/state.mjs";
import { createCard, cardLanguage, newCardLanguage, builtinTemplates, DEFAULT_DECK_ID } from "../public/js/carddata.mjs";

const make = (values) => createCard(values, builtinTemplates()[0], DEFAULT_DECK_ID);

test("a card's language: as saved, else what its writing settles", () => {
  assert.equal(cardLanguage(make({ word: "casa", translation: "house", language: "pt" })), "pt");
  assert.equal(cardLanguage(make({ word: "頭髮", translation: "hair" })), "zh");
  assert.equal(cardLanguage({ word: "ねこ" }), "ja");
  // Latin script isn't guessed: a short sentence reads as the wrong language.
  assert.equal(cardLanguage({ word: "zorra", example: "Un día la zorra salió a buscar comida." }), "");
});

test("a new card keeps the language it was saved in", () => {
  assert.equal(newCardLanguage({ word: "zorra" }, "es"), "es");
  assert.equal(newCardLanguage({ word: "zorra", language: "pt" }, "es"), "pt");
  // Typed in by hand while a Spanish video is open, a Chinese word is Chinese.
  assert.equal(newCardLanguage({ word: "銀行" }, "es"), "zh");
  assert.equal(newCardLanguage({ word: "銀行" }, "ja"), "ja");
  assert.equal(newCardLanguage({ word: "銀行" }, ""), "zh");
  assert.equal(make({ word: "zorra", language: "es" }).language, "es");
});

test("with a language chosen, Cards holds only that language's cards", () => {
  const zh = make({ word: "銀行", translation: "bank" });
  const es = make({ word: "zorra", translation: "fox", language: "es" });
  const unknown = make({ word: "ok", translation: "ok" });
  const before = state.cards;
  state.cards = [zh, es, unknown];
  try {
    state.cardLanguage = "";
    assert.equal(studyCards().length, 3);
    state.cardLanguage = "es";
    assert.deepEqual(cardsInDeck("all").map((c) => c.word), ["zorra", "ok"]);
    assert.deepEqual(getReviewQueue("all").map((c) => c.word).sort(), ["ok", "zorra"]);
    state.cardLanguage = "zh";
    assert.deepEqual(cardsInDeck(DEFAULT_DECK_ID).map((c) => c.word), ["銀行", "ok"]);
    assert.equal(inCardLanguage(es), false);
  } finally {
    state.cards = before;
    state.cardLanguage = "";
  }
});
