"""A recording with no picture (a LibriVox audiobook, a podcast's audio):
the player gives the screen to the transcript — no empty picture area — and
a play/pause button at the bottom, between the time gone and the length."""

import json
from pathlib import Path

from stele_browser import FakeGroq, PhoneEditionTestCase
from test_phone_edition import OFF_SCREEN, OVERLAPS, set_up_groq

TONE = (Path(__file__).parent / "fixtures" / "tone.mp3").read_bytes()
SPANISH = {
    "language": "spanish",
    "duration": 3.0,
    "words": [],
    "segments": [
        {"start": float(i), "end": i + 1.0, "text": text, "no_speech_prob": 0.01, "avg_logprob": -0.2}
        for i, text in enumerate([
            "Un águila y una zorra eran muy amigas.",
            "Decidieron vivir juntas, una en lo alto del árbol.",
            "Un día la zorra salió a buscar comida.",
        ])
    ],
}


class PhoneAudio(PhoneEditionTestCase):
    def audiobook(self, context=None):
        page, _ = self.phone(groq=FakeGroq(heard=SPANISH), context=context)
        page.context.route("https://archive.org/download/**", lambda r: r.fulfill(
            status=200, content_type="audio/mpeg", body=TONE, headers={"Access-Control-Allow-Origin": "*"}))
        set_up_groq(page)
        page.locator("#phoneStudy").tap()
        page.locator('.pd-lang[data-lang="es"]').tap()
        page.locator("#phoneDiscover .pd-card", has_text="El águila").tap()
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('zorra')", timeout=20000)
        page.wait_for_function("document.documentElement.dataset.phoneMedia === 'audio'", timeout=10000)
        return page

    def test_a_recording_is_its_transcript_and_a_button_to_play_or_pause(self):
        page = self.audiobook()
        # No picture area: the transcript starts under the top bar.
        self.assertTrue(page.locator("#video").is_hidden())
        self.assertTrue(page.locator(".phone-play-hint").is_hidden())
        top = page.evaluate("document.querySelector('.transcript-pane').getBoundingClientRect().top")
        self.assertLess(top, 80)
        button = page.locator("#phoneAudioPlay")
        self.assertTrue(button.is_visible())
        self.assertEqual(button.get_attribute("aria-label"), "Play")
        self.assertEqual(page.locator(".phone-audio-time").nth(1).inner_text(), "0:03")
        # The button sits clear of the transcript, under its last line.
        gap = page.evaluate("document.querySelector('.phone-audio-bar').getBoundingClientRect().top - document.querySelector('.transcript-pane').getBoundingClientRect().bottom")
        self.assertGreaterEqual(gap, 0)

        button.tap()
        page.wait_for_function("!document.querySelector('#video').paused")
        page.wait_for_function("document.querySelector('#phoneAudioPlay').getAttribute('aria-label') === 'Pause'")
        button.tap()
        page.wait_for_function("document.querySelector('#video').paused")
        page.wait_for_function("document.querySelector('#phoneAudioPlay').getAttribute('aria-label') === 'Play'")

    def test_a_video_keeps_its_picture_and_no_audio_button(self):
        page, _ = self.phone()
        set_up_groq(page)
        page.locator("#phoneDiscover .pd-card", has_text="聊齋志異").tap()
        page.locator("#phoneItem .pd-go").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')", timeout=20000)
        page.wait_for_function("document.documentElement.dataset.phoneMedia === 'video'")
        self.assertTrue(page.locator("#video").is_visible())
        self.assertTrue(page.locator("#phoneAudioPlay").is_hidden())
        video = page.locator("#video").bounding_box()
        pane = page.locator(".transcript-pane").bounding_box()
        self.assertGreaterEqual(pane["y"], video["y"] + video["height"])
        # Swipe up on the picture: the next line.
        first = page.evaluate("document.querySelector('#transcript .line.active')?.dataset.index ?? null")
        y = video["y"] + video["height"] - 20
        page.mouse.move(150, y)
        page.mouse.down()
        page.mouse.move(150, y - 120, steps=4)
        page.mouse.up()
        page.wait_for_function(f"document.querySelector('#transcript .line.active')?.dataset.index !== {json.dumps(first)}")

    def test_the_recording_layout_fits_every_width(self):
        for width, height in [(320, 640), (360, 760), (412, 915)]:
            with self.subTest(width=width):
                context = self.browser.new_context(
                    viewport={"width": width, "height": height}, device_scale_factor=2.6,
                    is_mobile=True, has_touch=True, reduced_motion="reduce",
                )
                self.addCleanup(context.close)
                page = self.audiobook(context)
                self.assertEqual(page.evaluate(OFF_SCREEN)["out"], [])
                found = page.evaluate(OVERLAPS)
                self.assertEqual((found["overlaps"], found["tight"]), ([], []))
