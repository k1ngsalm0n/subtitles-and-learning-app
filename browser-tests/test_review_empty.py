"""Review with nothing to review: a new reader is told how a card is made and
taken to their videos, not shown an empty card and keys for answering it."""

from stele_browser import AppTestCase, PhoneEditionTestCase
from test_phone_edition import set_up_groq


class ComputerReviewEmpty(AppTestCase):
    def test_no_cards_says_how_to_make_one_and_goes_to_the_videos(self):
        page = self.open(phone=False, width=1280, height=800)
        page.route("**/api/sync*", lambda r: r.abort())
        page.locator('.nav-tab[data-view="cards"]').click()
        card = page.locator("#reviewCard")
        self.assertIn("No cards yet", card.inner_text())
        self.assertIn("Click any word", card.inner_text())
        self.assertFalse(page.locator(".review-keys").is_visible())
        self.assertFalse(page.locator("#flipCard").is_visible())
        page.locator(".review-go-study").click()
        self.assertTrue(page.locator("#studyView").is_visible())


class PhoneReviewEmpty(PhoneEditionTestCase):
    def test_no_cards_says_how_to_make_one_and_goes_home(self):
        page, _ = self.phone()
        set_up_groq(page)
        page.locator('.phone-tab[data-tab="cards"]').tap()
        self.assertIn("Tap any word", page.locator("#reviewCard").inner_text())
        self.assertIn("No cards yet", page.locator("#phoneTitleSub").inner_text())
        swipe_hint = page.evaluate("getComputedStyle(document.querySelector('.review-panel'), '::after').content")
        self.assertEqual(swipe_hint, "none")
        page.locator(".review-go-study").tap()
        # Home: something to learn from.
        self.assertTrue(page.locator("#phoneDiscover").is_visible())
