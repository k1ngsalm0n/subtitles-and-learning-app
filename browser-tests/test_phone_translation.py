"""The player's language button (js/phone/translation.mjs): what the video is
in and what it's translated into, each in its own script, and the sheet
behind it — translate into another language (kept with the video), show or
hide the translation, and 简体 / 繁體 whenever Chinese is on screen, a Chinese
translation included."""

import json

from stele_browser import FakeGroq, PhoneEditionTestCase
from test_phone_edition import set_up_groq

SPANISH = {
    "language": "spanish",
    "duration": 2.0,
    "words": [],
    "segments": [
        {"start": 0.0, "end": 1.0, "text": "Un águila y una zorra eran muy amigas.", "no_speech_prob": 0.01, "avg_logprob": -0.2},
        {"start": 1.0, "end": 2.0, "text": "Un día la zorra salió a buscar comida.", "no_speech_prob": 0.01, "avg_logprob": -0.2},
    ],
}


class ChineseGroq(FakeGroq):
    """Translates into Chinese (Simplified, as models answer) when asked to."""

    def answer(self, route):
        request = route.request
        if request.method == "POST" and request.url.endswith("/chat/completions"):
            body = json.loads(request.post_data or "{}")
            system = body["messages"][0]["content"]
            if isinstance(system, str) and "subtitle translator" in system and "Chinese" in system:
                lines = body["messages"][1]["content"].split("\n")
                self.groq_calls.append({"url": request.url, "auth": request.headers.get("authorization", "")})
                reply = {str(i + 1): "头发很长" for i in range(len(lines))}
                route.fulfill(headers=self._cors(), json={"choices": [{"message": {"content": json.dumps(reply, ensure_ascii=False)}}]})
                return
        super().answer(route)


class PhoneTranslation(PhoneEditionTestCase):
    def spanish_video(self):
        page, groq = self.phone(groq=ChineseGroq(heard=SPANISH))
        set_up_groq(page)
        page.locator("#phoneStudy").tap()
        page.locator('.pd-lang[data-lang="es"]').tap()
        page.locator("#phoneDiscover .pd-card", has_text="El águila").tap()
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('zorra')", timeout=20000)
        page.wait_for_function("document.querySelector('#transcript .translation')?.textContent")
        return page, groq

    def test_a_spanish_video_says_spanish_and_is_translated_into_chinese(self):
        page, _ = self.spanish_video()
        # Spanish, not the Chinese and English it used to say whatever the video.
        self.assertEqual(page.inner_text("#phoneSubs"), "ES → EN")
        # Nothing Chinese on screen: no 简/繁, and no Pinyin button.
        self.assertTrue(page.locator("#phoneScript").is_hidden())
        self.assertTrue(page.locator('.phone-side-button[data-side="pinyin"]').is_hidden())

        page.locator("#phoneSubs").tap()
        page.wait_for_selector("#phoneTranslate:not([hidden])")
        rows = page.evaluate("[...document.querySelectorAll('.pt-lang')].map(r => [r.dataset.lang, r.querySelector('b').textContent, r.getAttribute('aria-selected')])")
        # Every language but the video's own, named as its speakers name it.
        self.assertNotIn("es", [code for code, _, _ in rows])
        self.assertIn(["zh", "中文", "false"], rows)
        self.assertIn(["en", "English", "true"], rows)
        self.assertIn(["de", "Deutsch", "false"], rows)
        self.assertTrue(page.locator(".pt-script").is_hidden())

        page.locator('.pt-lang[data-lang="zh"]').tap()
        page.wait_for_function("document.querySelector('.pt-status').textContent.includes('Saved')", timeout=20000)
        self.assertEqual(page.inner_text("#phoneSubs"), "ES → 中")
        # Chinese is on screen now, kept Traditional (the app's script) …
        self.assertIn("頭髮很長", page.inner_text("#transcript .translation"))
        self.assertTrue(page.locator(".pt-script").is_visible())
        # … and shown in Simplified at a tap, the Spanish left alone.
        page.locator('.pt-seg button[data-script="simp"]').tap()
        page.wait_for_function("document.querySelector('#transcript .translation').textContent.includes('头发很长')")
        self.assertIn("zorra", page.inner_text("#transcript .original"))
        self.assertEqual(page.locator('.pt-seg button[data-script="simp"]').get_attribute("aria-pressed"), "true")

        # Back closes the sheet before it leaves the player.
        self.assertTrue(page.evaluate("window.stelePhoneBack()"))
        self.assertTrue(page.locator("#phoneTranslate").is_hidden())
        self.assertEqual(page.evaluate("document.documentElement.dataset.phoneScreen"), "player")

        # Kept with the video: opened again after a reload, it's in Chinese.
        page.reload()
        page.wait_for_selector("#phoneDiscover .pd-card")
        page.locator("#phoneDiscover .pd-card", has_text="El águila").first.tap()
        self.assertEqual(page.inner_text("#phoneItem .pd-go"), "Open it")
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.querySelector('#transcript .translation')?.textContent.match(/頭髮|头发/)")
        self.assertEqual(page.inner_text("#phoneSubs"), "ES → 中")

    def test_the_translation_can_be_hidden_from_the_sheet(self):
        page, _ = self.spanish_video()
        page.locator("#phoneSubs").tap()
        page.locator(".pt-show input").uncheck()
        self.assertTrue(page.locator("#transcript .translation").first.is_hidden())
        self.assertIn("off", page.get_attribute("#phoneSubs", "class"))
        page.locator(".pt-show input").check()
        self.assertTrue(page.locator("#transcript .translation").first.is_visible())

    def test_a_chinese_video_says_so_and_keeps_its_script_switch(self):
        page, _ = self.phone()
        set_up_groq(page)
        page.locator("#phoneDiscover .pd-card", has_text="聊齋志異").tap()
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')", timeout=20000)
        self.assertEqual(page.inner_text("#phoneSubs"), "中 → EN")
        self.assertTrue(page.locator("#phoneScript").is_visible())
        page.wait_for_selector('.phone-side-button[data-side="pinyin"]:not([hidden])')
        page.locator("#phoneSubs").tap()
        self.assertTrue(page.locator(".pt-script").is_visible())
        self.assertNotIn("zh", page.evaluate("[...document.querySelectorAll('.pt-lang')].map(r => r.dataset.lang)"))
