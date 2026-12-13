"""Cards follows the language being studied: choosing Spanish from the top
bar's badge shows Spanish cards (and their due count), Chinese the Chinese
ones. A card whose language can't be told stays in both."""

import json

from stele_browser import PhoneEditionTestCase

NOW = "Date.now() - 1000"
CARDS = [
    {"id": "c-zh", "word": "銀行", "translation": "bank", "example": "我們去銀行"},
    {"id": "c-es", "word": "zorra", "translation": "fox", "example": "Un día la zorra salió.", "language": "es"},
    {"id": "c-old", "word": "ok", "translation": "fine"},
]


class PhoneCardsLanguage(PhoneEditionTestCase):
    def test_cards_show_only_the_language_studied(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, reduced_motion="reduce")
        self.addCleanup(context.close)
        context.add_init_script(f"""
            if (!localStorage.getItem('stele.cards')) {{
              const now = {NOW};
              const cards = {json.dumps(CARDS, ensure_ascii=False)}.map(c => ({{
                deckId: 'deck-default', templateId: 'tpl-default', frontFields: ['word'], backFields: ['translation'],
                state: 'new', step: 0, ease: 2.5, reps: 0, lapses: 0, interval: 1, due: now, createdAt: now, ...c }}));
              localStorage.setItem('stele.cards', JSON.stringify(cards));
              localStorage.setItem('stele.phone.study', 'zh');
            }}""")
        page, _ = self.phone(context=context)
        page.keyboard.press("Escape")
        due = lambda: page.locator(".phone-tab-cards .phone-badge").inner_text()
        page.wait_for_function("document.querySelector('.phone-tab-cards .phone-badge').textContent === '2'")

        page.locator('.phone-tab[data-tab="cards"]').tap()
        page.wait_for_selector("#reviewCard")
        self.assertIn("銀行", page.inner_text("#reviewCard"))
        self.assertNotIn("zorra", page.inner_text("#cardsView"))

        # Spanish: the Spanish card, never the Chinese one.
        page.locator('.phone-tab[data-tab="study"]').tap()
        page.locator("#phoneStudy").tap()
        page.locator('.pd-lang[data-lang="es"]').tap()
        page.wait_for_function("document.querySelector('.phone-tab-cards .phone-badge').textContent === '2'")
        page.locator('.phone-tab[data-tab="cards"]').tap()
        text = page.inner_text("#cardsView")
        self.assertNotIn("銀行", text)
        self.assertTrue("zorra" in text or "ok" in text, text)
        self.assertEqual(due(), "2")

        # French has none of its own; the card that can't be told is still there.
        page.locator('.phone-tab[data-tab="study"]').tap()
        page.locator("#phoneStudy").tap()
        page.locator('.pd-lang[data-lang="fr"]').tap()
        page.wait_for_function("document.querySelector('.phone-tab-cards .phone-badge').textContent === '1'")
        # Remembered: after a reload it's still Spanish-free French.
        page.reload()
        page.wait_for_function("document.querySelector('.phone-tab-cards .phone-badge')?.textContent === '1'")
        # Older cards are given the language they're in, once it can be told.
        page.wait_for_function("JSON.parse(localStorage.getItem('stele.cards')).find(c => c.id === 'c-zh').language === 'zh'", timeout=10000)
        self.assertIsNone(page.evaluate("JSON.parse(localStorage.getItem('stele.cards')).find(c => c.id === 'c-old').language || null"))
