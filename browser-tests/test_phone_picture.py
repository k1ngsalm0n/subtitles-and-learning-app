"""A picture's translation is laid over the picture, where each line was
read from, instead of a transcript under it; a switch shows the picture as
it is or translated, and a tap on a line shows its own words there."""

from pathlib import Path

from stele_browser import FakeGroq, PhoneEditionTestCase
from test_phone_edition import OFF_SCREEN, OVERLAPS, set_up_groq

MENU = (Path(__file__).parent / "fixtures" / "menu.png").read_bytes()
# fixtures/menu.png's lines and where they are (made with PIL, 720×960).
SEEN = [
    {"text": "老王麵館", "chrome": False, "box": [83, 64, 494, 140]},
    {"text": "牛肉麵　一百八十元", "chrome": False, "box": [83, 285, 683, 335]},
    {"text": "小籠包　一百二十元", "chrome": False, "box": [83, 410, 683, 460]},
    {"text": "酸辣湯　六十元", "chrome": False, "box": [83, 535, 550, 585]},
    {"text": "今天公休，明天見", "chrome": False, "box": [83, 805, 572, 853]},
]

BLOCKS = """() => [...document.querySelectorAll('#phonePictureText .phone-picture-line')].map(b => {
  const r = b.getBoundingClientRect();
  return { text: b.textContent, x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom,
           fits: b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1,
           bg: getComputedStyle(b).backgroundColor, fg: getComputedStyle(b).color, size: parseFloat(getComputedStyle(b).fontSize) };
})"""


class PhonePicture(PhoneEditionTestCase):
    def menu(self, width=390, height=844):
        context = self.browser.new_context(viewport={"width": width, "height": height}, has_touch=True, is_mobile=True, device_scale_factor=2, reduced_motion="reduce")
        self.addCleanup(context.close)
        page, groq = self.phone(groq=FakeGroq(seen=SEEN), context=context)
        set_up_groq(page)
        page.locator(".phone-tab-add").tap()
        with page.expect_file_chooser() as chooser:
            page.locator('.phone-add-choice[data-add="picture"]').tap()
        chooser.value.set_files({"name": "menu.png", "mimeType": "image/png", "buffer": MENU})
        page.wait_for_function("document.querySelectorAll('#phonePictureText .phone-picture-line').length === 5", timeout=15000)
        return page, groq

    def test_the_translation_sits_on_the_picture_and_the_original_is_a_tap_away(self):
        page, _ = self.menu()
        root = page.evaluate("document.documentElement.dataset.phonePicture")
        self.assertEqual(root, "translation")
        # No transcript: the picture has the screen.
        self.assertTrue(page.locator(".transcript-pane").is_hidden())
        picture = page.locator("#imageView").bounding_box()
        self.assertGreater(picture["height"], 600)
        blocks = page.evaluate(BLOCKS)
        self.assertTrue(all(b["text"].startswith("EN ") for b in blocks), blocks)
        # Each over its line, top to bottom, inside the picture, its text fitting.
        ys = [b["y"] for b in blocks]
        self.assertEqual(ys, sorted(ys))
        for b in blocks:
            self.assertTrue(b["fits"], b)
            self.assertGreaterEqual(b["size"], 10)
            self.assertGreaterEqual(b["x"], picture["x"] - 1)
            self.assertLessEqual(b["right"], picture["x"] + picture["width"] + 1)
        # Painted in the picture's own colours: the sign's red band behind
        # the name, the menu's cream behind a dish.
        self.assertEqual(blocks[0]["bg"], "rgb(140, 30, 30)")
        r, g, b_ = [int(v) for v in blocks[1]["bg"][4:-1].split(",")]
        self.assertGreater(r, 230)
        self.assertEqual(page.evaluate(OFF_SCREEN)["out"], [])

        # A tap on a line shows its own words, a second tap the translation.
        page.locator("#phonePictureText .phone-picture-line").nth(1).tap()
        self.assertIn("牛肉麵", page.locator("#phonePictureText .phone-picture-line").nth(1).inner_text())
        page.locator("#phonePictureText .phone-picture-line").nth(1).tap()
        self.assertTrue(page.locator("#phonePictureText .phone-picture-line").nth(1).inner_text().startswith("EN "))

        # Original: the picture as it is.
        page.locator('#phonePictureShow button[data-show="original"]').tap()
        self.assertEqual(page.locator("#phonePictureText .phone-picture-line").count(), 0)
        self.assertEqual(page.locator('#phonePictureShow button[data-show="original"]').get_attribute("aria-pressed"), "true")
        page.locator('#phonePictureShow button[data-show="translation"]').tap()
        self.assertEqual(page.locator("#phonePictureText .phone-picture-line").count(), 5)
        # Words to learn still opens from the side.
        self.assertTrue(page.locator('.phone-side-button[data-side="words"]').is_visible())
        self.assertFalse(page.locator('.phone-side-button[data-side="save"]').is_visible())

    def test_every_width_keeps_the_lines_on_the_picture(self):
        for width, height in ((320, 640), (360, 780), (412, 915)):
            with self.subTest(width=width):
                page, _ = self.menu(width, height)
                self.assertEqual(page.evaluate(OFF_SCREEN)["out"], [])
                picture = page.locator("#imageView").bounding_box()
                switch = page.locator("#phonePictureShow").bounding_box()
                self.assertGreaterEqual(switch["y"], picture["y"] + picture["height"] - 1)
                for b in page.evaluate(BLOCKS):
                    self.assertTrue(b["fits"], b)
                    self.assertLessEqual(b["right"], width)
