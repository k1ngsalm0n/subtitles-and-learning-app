"""The phone's Home: things to learn from in the language being studied
(public/data/discover.json, js/phone/discover.mjs), the badge that changes
that language and tints the app in its colours, and what "Learn" does —
an audiobook downloaded and transcribed on the phone itself, a YouTube
video handed to the linked computer, or, unlinked, how to link one.

Pictures and recordings are answered by stele_browser (no network)."""

import json

from stele_browser import PhoneEditionTestCase
from test_phone_edition import open_library, set_up_groq


def home(page):
    page.wait_for_selector("#phoneDiscover .pd-card")


def card_titles(page):
    return page.evaluate("[...document.querySelectorAll('#phoneDiscover .pd-card .pd-text b')].map(b => b.textContent)")


class PhoneDiscover(PhoneEditionTestCase):
    def test_home_lists_things_to_learn_and_the_badge_changes_the_language(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        home(page)
        root = lambda key: page.evaluate(f"document.documentElement.dataset.{key}")
        self.assertEqual(root("phoneScreen"), "discover")
        self.assertEqual(root("study"), "zh")
        self.assertIn("中文", page.inner_text("#phoneStudy"))
        self.assertEqual(page.inner_text("#phoneTitleSub"), "Learning Chinese")
        # A row per kind of thing, each with something in it.
        kinds = page.evaluate("[...document.querySelectorAll('#phoneDiscover .pd-section')].map(s => s.dataset.kind)")
        self.assertEqual(kinds, ["video", "podcast", "audiobook", "music"])
        self.assertIn("稻香 Rice Field", card_titles(page))
        # Their pictures are YouTube's and archive.org's.
        thumbs = page.evaluate("[...document.querySelectorAll('#phoneDiscover .pd-thumb')].map(t => t.style.getPropertyValue('--thumb'))")
        self.assertTrue(all("i.ytimg.com" in t or "archive.org/services/img" in t for t in thumbs), thumbs)

        # The badge: every language there's something for, this one ticked.
        page.locator("#phoneStudy").tap()
        page.wait_for_selector("#phoneStudyPicker:not([hidden])")
        langs = page.evaluate("[...document.querySelectorAll('.pd-lang')].map(b => [b.dataset.lang, b.getAttribute('aria-selected')])")
        self.assertEqual(sorted(code for code, _ in langs), ["de", "en", "es", "fr", "pt", "zh"])
        self.assertIn(["zh", "true"], langs)
        # Back closes the list first.
        self.assertTrue(page.evaluate("window.stelePhoneBack()"))
        self.assertFalse(page.locator("#phoneStudyPicker").is_visible())
        page.locator("#phoneStudy").tap()
        page.locator('.pd-lang[data-lang="es"]').tap()

        # Spanish things, a Spanish greeting, Spanish colours — lightly: the
        # accent the reader chose stays.
        self.assertEqual(root("study"), "es")
        self.assertIn("¡Hola!", page.inner_text(".pd-hello"))
        self.assertIn("La Bicicleta", card_titles(page))
        self.assertNotIn("稻香 Rice Field", card_titles(page))
        self.assertEqual(page.inner_text("#phoneTitleSub"), "Learning Spanish")
        accent_before = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent')")
        self.assertEqual(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--study-1').trim()"), "#c8202f")
        self.assertEqual(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent')"), accent_before)
        self.assertNotEqual(page.evaluate("getComputedStyle(document.querySelector('.topbar'), '::after').backgroundImage"), "none")

        # Kept: it's still Spanish after a reload.
        self.assertEqual(page.evaluate("localStorage.getItem('stele.phone.study')"), "es")
        page.reload()
        home(page)
        self.assertEqual(root("study"), "es")
        self.assertIn("Español", page.inner_text("#phoneStudy"))

    def test_chips_narrow_it_down_by_kind_and_level(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        home(page)
        page.locator('.pd-chip[data-kind="podcast"]').tap()
        kinds = page.evaluate("[...document.querySelectorAll('#phoneDiscover .pd-card')].map(c => c.dataset.kind)")
        self.assertTrue(kinds and set(kinds) == {"podcast"}, kinds)
        # One kind is one column of big cards, not a row.
        self.assertEqual(page.locator("#phoneDiscover .pd-grid").count(), 1)
        page.locator('.pd-chip[data-kind="podcast"]').tap()
        page.locator(".pd-chip-level", has_text="Beginner").tap()
        levels = page.evaluate("[...document.querySelectorAll('#phoneDiscover .pd-card .pd-level')].map(l => l.textContent)")
        self.assertTrue(levels and set(levels) == {"Beginner"}, levels)

    def test_an_audiobook_is_downloaded_and_transcribed_on_the_phone(self):
        page, groq = self.phone()
        set_up_groq(page)
        home(page)
        page.locator("#phoneDiscover .pd-card", has_text="聊齋志異").tap()
        sheet = page.locator("#phoneItem")
        sheet.wait_for()
        self.assertIn("LibriVox", sheet.inner_text())
        self.assertEqual(page.locator("#phoneItem .pd-web").get_attribute("href"), "https://archive.org/details/liaozhai_zhiyi_0906_librivox-1")
        page.locator("#phoneItem .pd-go").tap()
        # Downloaded by the phone, then written out by Groq, in the player.
        page.wait_for_function("document.documentElement.dataset.phoneScreen === 'player'")
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')", timeout=20000)
        self.assertTrue(any(r["url"].startswith("https://archive.org/download/liaozhai") for r in groq.requests))
        self.assertTrue(any(c["url"].endswith("/audio/transcriptions") for c in groq.groq_calls))
        self.assertIn("聊齋志異 · 考城隍", page.inner_text("#phoneStageBack"))

        # It's in the Library now, and Home says so; tapped there, it opens.
        page.locator("#phoneStageBack").tap()
        self.assertEqual(page.evaluate("document.documentElement.dataset.phoneScreen"), "library")
        page.locator("#videoList .video-row", has_text="聊齋志異").wait_for()
        page.locator('.phone-tab[data-tab="study"]').tap()
        saved = page.locator("#phoneDiscover .pd-card", has_text="聊齋志異").locator(".pd-saved")
        saved.wait_for()
        self.assertEqual(saved.inner_text(), "In Library")
        page.locator("#phoneDiscover .pd-card", has_text="聊齋志異").tap()
        self.assertEqual(page.inner_text("#phoneItem .pd-go"), "Open it")
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.documentElement.dataset.phoneScreen === 'player'")
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')")

    def test_a_failed_download_says_so_and_can_be_tried_again(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        page.context.route("https://archive.org/download/**", lambda r: r.fulfill(status=503, body="busy"))
        home(page)
        page.locator("#phoneDiscover .pd-card", has_text="弟子規").tap()
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_selector("#phoneItem .pd-status:not([hidden])")
        self.assertIn("503", page.inner_text("#phoneItem .pd-status"))
        self.assertEqual(page.inner_text("#phoneItem .pd-go"), "Try again")
        self.assertEqual(page.evaluate("document.documentElement.dataset.phoneScreen"), "discover")

    def test_unlinked_a_youtube_video_says_how_to_link_a_computer(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        home(page)
        page.locator("#phoneDiscover .pd-card", has_text="稻香").tap()
        self.assertIn("computer", page.inner_text("#phoneItem .pd-how"))
        self.assertEqual(page.locator("#phoneItem .pd-web").get_attribute("href"), "https://www.youtube.com/watch?v=sHD_z90ZKV0")
        self.assertEqual(page.locator("#phoneItem .pd-web").get_attribute("target"), "_blank")
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.querySelector('#settingsView').classList.contains('active')")
        page.wait_for_function("[...document.querySelectorAll('.phone-settings-card.on')].some(c => c.textContent.includes('Your computer'))")
