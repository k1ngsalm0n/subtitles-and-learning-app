"""The light theme where it meets something dark, and notes that would cover
the word sheet's buttons."""

from stele_browser import AppTestCase, PhoneEditionTestCase
from test_phone_edition import set_up_groq, open_player

SHOW_NOTE = "import('/js/toast.mjs').then((m) => m.showToast('A note'))"


def light(context):
    context.add_init_script("localStorage.setItem('stele.theme', 'light')")


class WordSheetNotes(AppTestCase):
    def test_a_note_goes_to_the_top_while_the_word_sheet_is_up(self):
        page = self.open(phone=True)
        page.route("**/api/sync*", lambda r: r.abort())
        page.locator("#transcript .word").first.tap()
        sheet = page.locator(".word-bubble")
        sheet.wait_for()
        page.evaluate(SHOW_NOTE)
        note = page.locator(".toast").last
        note.wait_for()
        self.assertLess(note.bounding_box()["y"] + note.bounding_box()["height"], sheet.bounding_box()["y"])


class PhoneLightWordCard(PhoneEditionTestCase):
    def test_the_dark_word_card_keeps_dark_colours_in_the_light_theme(self):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                                       has_touch=True, reduced_motion="reduce")
        self.addCleanup(ctx.close)
        light(ctx)
        page, _ = self.phone(context=ctx)
        self.assertEqual(page.evaluate("document.documentElement.dataset.theme"), "light")
        set_up_groq(page)
        open_player(page)
        page.locator("#transcript .word").first.tap()
        page.locator(".word-bubble").wait_for()
        # The card's own text colour, and the light tone colours replaced by
        # the dark theme's (light-theme tone 3 is #15803d, deep green).
        colours = page.evaluate("""() => {
          const b = document.querySelector('.word-bubble'), cs = getComputedStyle(b);
          return { tone3: cs.getPropertyValue('--tone3').trim(), text: cs.getPropertyValue('--text').trim() };
        }""")
        self.assertEqual(colours, {"tone3": "#9be37d", "text": "#f3e6d6"})
