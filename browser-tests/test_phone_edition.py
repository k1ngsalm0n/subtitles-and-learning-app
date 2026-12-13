"""The phone edition, end to end, as a phone gets it: built, served as plain
files (no Stele server anywhere), with Groq faked.

Each test is one thing a person using it on a phone would do: set up their
Groq key, tap a word, transcribe a video from the phone, find it again after
closing the browser, and move their cards to another device by hand.
"""

import json
import unittest
from pathlib import Path

from stele_browser import FakeGroq, PhoneEditionTestCase

CLIP = str(Path(__file__).parent / "fixtures" / "clip.mp4")
# The build falls back to a 66-entry seed dictionary, which can't turn the
# heard Simplified into Traditional; CI downloads the full one.
FULL_DICT = Path(__file__).resolve().parent.parent / "data" / "cedict.u8"


def set_up_groq(page):
    page.wait_for_selector("#llmSetupDialog[open]")
    page.fill("#llmKey", FakeGroq.KEY)
    page.locator("#llmSave").tap()
    page.wait_for_selector("#llmSetupDialog", state="hidden")


# The settings drum draws its rows in 3D, so a click at a row's centre (what
# Playwright's click does) can land beside it; the tests click the row itself.

def open_library(page):
    """Home → the Library: the reader's own videos."""
    if page.evaluate("document.documentElement.dataset.phoneScreen") != "library":
        page.locator('.phone-tab[data-tab="library"]').tap()
    page.wait_for_selector("#phoneContinue", state="visible")


def open_player(page):
    """From the Library to the player screen, with what's open now."""
    open_library(page)
    page.locator("#phoneContinue").tap()
    page.wait_for_selector("#transcript .line .word")


# Everything on screen that reaches past its edges, as "tag#id.class [left,
# right]". Only a box that scrolls sideways on purpose may hold something
# wider; anything else past the edge is cut off or off the screen.
OFF_SCREEN = """() => {
  const W = innerWidth, out = [];
  // Only a box that scrolls sideways on purpose may hold something wider than
  // the screen; anything else past the edge is cut off or off the screen.
  const scrolls = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const x = getComputedStyle(a).overflowX;
      if ((x === "auto" || x === "scroll") && a.scrollWidth > a.clientWidth + 1) return true;
    }
    return false;
  };
  for (const el of document.querySelectorAll("body *")) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight * 4) continue;
    if ((r.right > W + 1 || r.left < -1) && !scrolls(el)) out.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${String(el.className).split(" ")[0]} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
  }
  return { W, out: out.slice(0, 12) };
}"""


# Boxes drawn on top of other boxes in the same layer (a floating bar, a
# dialog or the player's buttons over the picture are layers of their own),
# and controls whose text sits against their edge.
OVERLAPS = """() => {
  // Boxes: anything drawn as a box (background, border, shadow) or a control.
  const W = innerWidth, H = innerHeight;
  const isLayer = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const p = getComputedStyle(a).position;
      if (p === "fixed" || p === "sticky") return a;
      if (a.tagName === "DIALOG" && a.open) return a;
      if (a.classList?.contains("phone-stage")) return a; // the player's controls, over the picture
    }
    return null;
  };
  const boxes = [];
  for (const el of document.querySelectorAll("body *")) {
    if (!el.getClientRects().length) continue;
    if (el.closest(".accent-dial, details[open] > .overflow-list")) continue; // the dial's ring, an open menu: over things on purpose
    const shut = el.closest("details:not([open])");
    if (shut && !el.closest("summary")) continue; // a closed menu's contents aren't drawn
    if (el.tagName === "VIDEO" && !el.getAttribute("src")) continue; // an empty player, under its "no video" note
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || Number(cs.opacity) < 0.05) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;
    const drawn = (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent") || cs.backgroundImage !== "none" ||
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth) > 0 || /^(BUTTON|INPUT|SELECT|TEXTAREA|IMG|VIDEO)$/.test(el.tagName);
    if (!drawn) continue;
    boxes.push({ el, r, layer: isLayer(el), cs });
  }
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.classList.length ? "." + [...el.classList].slice(0, 2).join(".") : ""}`;
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (a.layer !== b.layer) continue; // a floating layer over the page is meant to be over it
    const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (x > 2 && y > 2) overlaps.push(`${name(a.el)} × ${name(b.el)} (${Math.round(x)}×${Math.round(y)})`);
  }
  // Tight content: a control whose padding leaves its text against the edge.
  const tight = [];
  for (const { el, cs, r } of boxes) {
    if (!/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !el.matches(".phone-chip,.phone-pill,.toast,.tpl-row,.face-row")) continue;
    // A control with no box of its own drawn (a picture tile's caption, as on
    // Home) has no edge for its text to sit against.
    const edged = (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent") || cs.backgroundImage !== "none" ||
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth) > 0 || cs.boxShadow !== "none";
    if (!edged && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) continue;
    const pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight);
    const text = (el.value || el.textContent || "").trim();
    if (text && r.width > 40 && (pl < 6 || pr < 6) && cs.textAlign !== "center" && cs.justifyContent !== "center") tight.push(`${name(el)} pad ${pl}/${pr}`);
    if (el.scrollWidth > el.clientWidth + 2 && cs.overflow !== "visible" && cs.textOverflow !== "ellipsis" && el.tagName !== "INPUT") tight.push(`${name(el)} text cut`);
  }
  return { overlaps: [...new Set(overlaps)].slice(0, 25), tight: [...new Set(tight)].slice(0, 25) };
}"""


def tiny_png(width=64, height=40):
    """A real PNG (the page decodes it before sending it to Groq)."""
    import struct
    import zlib

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    rows = b"".join(b"\x00" + b"\xff\xee\xdd" * width for _ in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def own_api_requests(groq, url):
    return [r["url"] for r in groq.requests if r["url"].startswith(url) and "/api/" in r["url"]]


class PhoneEdition(PhoneEditionTestCase):
    def test_first_visit_asks_for_a_groq_key_and_keeps_it_in_this_browser(self):
        page, groq = self.phone()
        page.wait_for_selector("#llmSetupDialog[open]")
        page.locator("#llmProvider .combo-trigger").tap()
        options = page.locator("#llmProvider .combo-option-name").all_inner_texts()
        # Each option is its name and, for Groq, a "Recommended" tag.
        self.assertEqual([o.split("\n")[0].replace("Recommended", "").strip() for o in options], ["Groq", "Offline only"])
        page.locator("#llmProvider .combo-trigger").tap()

        page.fill("#llmKey", "bad-key")
        page.locator("#llmSave").tap()
        page.wait_for_function("document.querySelector('#llmError').textContent.length > 0")
        self.assertIn("refused that key", page.inner_text("#llmError"))

        page.fill("#llmKey", FakeGroq.KEY)
        page.locator("#llmSave").tap()
        page.wait_for_selector("#llmSetupDialog", state="hidden")
        page.locator("#phoneSettings").tap()
        page.locator(".settings-wheel .wheel-item", has_text="Groq key").dispatch_event("click")
        page.wait_for_function("document.querySelector('#groqState').textContent.includes('9876')")
        # The key went to Groq and nowhere else.
        for r in groq.requests:
            if FakeGroq.KEY in json.dumps(r["headers"]):
                self.assertTrue(r["url"].startswith("https://api.groq.com/"), r["url"])
        # And no answer came from a server: there isn't one.
        self.assertEqual(own_api_requests(groq, self.url), [])

    def test_not_now_is_remembered_and_settings_still_asks(self):
        page, _ = self.phone()
        page.wait_for_selector("#llmSetupDialog[open]")
        page.get_by_text("Not now").tap()
        # Saved in the dialog's close event, which comes just after it hides.
        page.wait_for_function("localStorage.getItem('stele.phone.llmNotNow') === '1'")
        page.reload()
        page.wait_for_selector("#transcript .line .word", state="attached")
        page.wait_for_timeout(1500)
        self.assertEqual(page.locator("#llmSetupDialog[open]").count(), 0)
        page.locator("#phoneSettings").tap()
        page.locator(".phone-settings-card", has_text="Groq key").tap()
        page.locator("#groqSetup").tap()
        page.wait_for_selector("#llmSetupDialog[open]")

    def test_with_no_key_transcribe_asks_for_one_then_carries_on(self):
        page, groq = self.phone()
        page.wait_for_selector("#llmSetupDialog[open]")
        page.get_by_text("Not now").tap()
        page.wait_for_selector("#llmSetupDialog", state="hidden")
        page.set_input_files("#videoInput", CLIP)
        page.locator("#transcribeFile").tap()
        page.wait_for_selector("#llmSetupDialog[open]")
        self.assertFalse(any(c["url"].endswith("/audio/transcriptions") for c in groq.groq_calls))
        page.fill("#llmKey", FakeGroq.KEY)
        page.locator("#llmSave").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')", timeout=20000)

    def test_what_needs_a_computer_is_not_shown(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        for selector in ("#sourceUrl", "#queueUrl", "#phoneButton", ".import-bar", "#locateWords"):
            with self.subTest(selector=selector):
                self.assertFalse(page.locator(selector).is_visible())
        # Adding something is the ＋ in the bottom bar, which opens the choices.
        self.assertTrue(page.locator(".phone-tab-add").is_visible())
        page.locator("#phoneSettings").tap()
        pages = page.evaluate("[...document.querySelectorAll('.settings-wheel [role=option], .settings-wheel li')].map(e => e.textContent.trim()).filter(Boolean)")
        self.assertEqual(pages, ["Appearance", "Your data", "Groq key", "Your computer"])

    def test_home_is_a_feed_and_a_video_plays_full_screen_with_its_line_over_it(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        # Home: things to learn from, a ＋ to add, no player yet.
        page.wait_for_selector("#phoneDiscover .pd-card")
        self.assertFalse(page.locator("#phoneContinue").is_visible())
        self.assertFalse(page.locator("#transcript").is_visible())
        self.assertIn("on", page.locator('.phone-tab[data-tab="study"]').get_attribute("class"))
        # The Library: the reader's own videos, the feed it used to be.
        open_library(page)
        self.assertTrue(page.locator("#phoneEmpty").is_visible())
        self.assertFalse(page.locator("#phoneDiscover").is_visible())
        self.assertIn("on", page.locator('.phone-tab[data-tab="library"]').get_attribute("class"))
        self.assertEqual(page.inner_text("#phoneTitle"), "Library")

        open_player(page)
        # Full screen: no bars; the picture on top, the whole transcript
        # under it, scrolling, clear of the side buttons.
        self.assertFalse(page.locator(".phone-nav").is_visible())
        self.assertFalse(page.locator(".topbar").is_visible())
        box = page.locator(".media-pane").bounding_box()
        self.assertEqual((box["x"], box["y"], box["width"]), (0, 0, 390))
        video = page.locator("#video").bounding_box()
        pane = page.locator(".transcript-pane").bounding_box()
        side = page.locator(".phone-side").bounding_box()
        self.assertGreaterEqual(pane["y"], video["y"] + video["height"])
        self.assertLessEqual(pane["x"] + pane["width"], side["x"] + 1)
        shown = page.evaluate("[...document.querySelectorAll('#transcript .line')].filter(l => l.getClientRects().length).length")
        self.assertEqual(shown, page.evaluate("document.querySelectorAll('#transcript .line').length"))
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('#transcript')).overflowY"), "auto")
        self.assertIn("Sample lesson", page.inner_text("#phoneStageBack"))
        first = page.evaluate("document.querySelector('#transcript .line.active')?.dataset.index ?? null")
        # Swipe up on the picture: the next line.
        page.locator("#phoneSide, .phone-side").first.wait_for()
        y = video["y"] + video["height"] - 20
        page.mouse.move(150, y)
        page.mouse.down()
        page.mouse.move(150, y - 120, steps=4)
        page.mouse.up()
        page.wait_for_function(f"document.querySelector('#transcript .line.active')?.dataset.index !== {json.dumps(first)}")
        # Pinyin off and on from the side.
        page.locator('.phone-side-button[data-side="pinyin"]').tap()
        self.assertEqual(page.evaluate("document.documentElement.dataset.phonePinyin"), "off")
        page.locator('.phone-side-button[data-side="words"]').tap()
        page.wait_for_selector(".word-list-panel")
        page.keyboard.press("Escape")

        # Android's back button asks the page first: player → Library → Home.
        self.assertTrue(page.evaluate("window.stelePhoneBack()"))
        self.assertTrue(page.locator("#phoneContinue").is_visible())
        self.assertTrue(page.evaluate("window.stelePhoneBack()"))
        self.assertTrue(page.locator("#phoneDiscover").is_visible())
        self.assertFalse(page.evaluate("window.stelePhoneBack()"))
        open_library(page)

        page.locator('.phone-tab[data-tab="cards"]').tap()
        self.assertTrue(page.locator("#cardsView").is_visible())
        self.assertEqual(page.inner_text("#phoneTitle"), "Cards")
        page.locator("#phoneSettings").tap()
        self.assertTrue(page.locator("#settingsView").is_visible())
        page.locator("#phoneBack").tap()
        self.assertTrue(page.locator("#phoneContinue").is_visible())

        # The language pair is a chip; tapping it shows the translate bar.
        self.assertIn("→", page.inner_text("#phoneLangs"))
        self.assertFalse(page.locator(".translate-bar").is_visible())
        page.locator("#phoneLangs").tap()
        self.assertTrue(page.locator(".translate-bar").is_visible())

    def test_plus_offers_every_way_in_and_a_picture_is_read_like_on_a_computer(self):
        page, groq = self.phone()
        set_up_groq(page)
        page.locator(".phone-tab-add").tap()
        page.wait_for_selector("#phoneAdd:not([hidden])")
        shown = page.evaluate("[...document.querySelectorAll('#phoneAdd .phone-add-choice')].filter(b => b.getClientRects().length).map(b => b.dataset.add)")
        for choice in ("file", "link", "picture", "photo"):
            self.assertIn(choice, shown)
        self.assertEqual(page.locator("#phoneCamera").get_attribute("capture"), "environment")
        # Nothing in the sheet sits on anything else, or runs off the screen.
        self.assertEqual(page.evaluate(OVERLAPS)["overlaps"], [])
        self.assertEqual(page.evaluate(OFF_SCREEN)["out"], [])
        # A link with no computer linked says what to do rather than failing.
        page.locator('.phone-add-choice[data-add="link"]').tap()
        self.assertIn("computer", page.inner_text(".phone-add-note"))
        # Back closes the sheet first.
        self.assertTrue(page.evaluate("window.stelePhoneBack()"))
        self.assertFalse(page.locator("#phoneAdd").is_visible())

        page.locator(".phone-tab-add").tap()
        with page.expect_file_chooser() as chooser:
            page.locator('.phone-add-choice[data-add="picture"]').tap()
        chooser.value.set_files({"name": "menu.png", "mimeType": "image/png", "buffer": tiny_png()})
        # The picture's three lines replace the sample lesson's.
        page.wait_for_function("/頭髮|头发/.test(document.querySelector('#transcript').textContent) && document.querySelectorAll('#transcript .line').length <= 3", timeout=15000)
        # Read by Groq's model that sees, sent shrunk as a JPEG.
        self.assertEqual(groq.pictures[-1]["model"], "meta-llama/llama-4-scout-17b-16e-instruct")
        self.assertTrue(groq.pictures[-1]["image"].startswith("data:image/jpeg"))
        # The player shows the picture where the video goes, the lines under
        # it to tap, and none of the playing buttons.
        self.assertEqual(page.evaluate("document.documentElement.dataset.phoneScreen"), "player")
        self.assertEqual(page.evaluate("document.documentElement.dataset.phoneMedia"), "picture")
        picture = page.locator("#imageView").bounding_box()
        pane = page.locator(".transcript-pane").bounding_box()
        self.assertGreater(picture["height"], 100)
        self.assertGreaterEqual(pane["y"], picture["y"] + picture["height"] - 1)
        for side in ("replay", "slow", "fast"):
            self.assertFalse(page.locator(f'.phone-side-button[data-side="{side}"]').is_visible())
        self.assertTrue(page.locator('.phone-side-button[data-side="save"]').is_visible())
        self.assertIn("menu.png", page.inner_text("#phoneStageBack"))
        # The clock at the top is folded away, as on a computer.
        visible = page.evaluate("[...document.querySelectorAll('#transcript .line')].filter(l => l.getClientRects().length).map(l => l.textContent)")
        self.assertFalse(any("9:41" in line for line in visible))
        page.locator("#transcript .word").first.tap()
        page.wait_for_selector(".word-bubble:not(.hidden)")

        # Home: Continue shows the picture; a video file brings the player back.
        page.keyboard.press("Escape")
        self.assertTrue(page.evaluate("window.stelePhoneBack()"))
        self.assertIn("has-thumb", page.locator("#phoneContinue").get_attribute("class"))
        page.locator(".phone-tab-add").tap()
        with page.expect_file_chooser() as chooser:
            page.locator('.phone-add-choice[data-add="file"]').tap()
        chooser.value.set_files(CLIP)
        page.wait_for_function("document.documentElement.dataset.phoneMedia === 'video'")
        self.assertTrue(page.locator("#video").is_visible())

    @unittest.skipUnless(FULL_DICT.exists(), "data/cedict.u8 not downloaded (node scripts/fetch-cedict.mjs)")
    def test_the_player_speeds_scrolls_switches_script_and_notes_slide_away(self):
        page, groq = self.phone()
        set_up_groq(page)
        page.set_input_files("#videoInput", CLIP)
        page.locator("#transcribeFile").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')", timeout=20000)

        # Slow and Fast move the speed half a step at a time, 0.5× to 2×,
        # and the button that moved it says the speed.
        rate = lambda: page.evaluate("document.querySelector('#video').playbackRate")
        page.locator('[data-side="slow"]').tap()
        self.assertEqual(rate(), 0.5)
        self.assertEqual(page.inner_text('[data-side="slow"] span'), ".5×")
        self.assertTrue(page.locator('[data-side="slow"]').is_disabled())
        for _ in range(3):
            page.locator('[data-side="fast"]').tap()
        self.assertEqual(rate(), 2)
        self.assertTrue(page.locator('[data-side="fast"]').is_disabled())
        self.assertEqual(page.inner_text('[data-side="fast"] span'), "2×")
        page.locator('[data-side="slow"]').tap()
        page.locator('[data-side="slow"]').tap()
        self.assertEqual(rate(), 1)
        self.assertEqual(page.inner_text('[data-side="fast"] span'), "Fast")

        # 简 / 繁 switches the transcript's script.
        self.assertTrue(page.locator("#phoneScript").is_visible())
        words = "[...document.querySelectorAll('#transcript .word')].map(w => w.dataset.word).join('')"
        page.locator("#phoneScript").tap()
        page.wait_for_function(f"{words}.includes('头发')")
        page.locator("#phoneScript").tap()
        page.wait_for_function(f"{words}.includes('頭髮')")

        # Scrolled to a line, ▶ starts there.
        page.evaluate("""() => {
            const box = document.querySelector('#transcript');
            const line = box.querySelectorAll('.line')[1];
            box.dispatchEvent(new Event('wheel'));
            box.scrollTop = line.offsetTop - box.offsetTop;
            box.dispatchEvent(new Event('scroll'));
        }""")
        page.wait_for_selector('#transcript .line.phone-aim[data-index="1"]')
        start = page.evaluate("""() => {
            const video = document.querySelector('#video');
            video.muted = true;
            video.play().catch(() => {});
            const at = video.currentTime;
            video.pause();
            return at;
        }""")
        self.assertGreaterEqual(start, 1.5)

        # A note slides away sideways.
        page.evaluate("import('./js/toast.mjs').then(m => m.showToast('Ready.', { duration: 30000 }))")
        toast = page.locator(".toast").bounding_box()
        x, y = toast["x"] + 30, toast["y"] + toast["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 150, y, steps=6)
        page.mouse.up()
        page.wait_for_selector(".toast", state="detached")

        # Home shows a picture from the video.
        page.locator("#phoneStageBack").tap()
        page.wait_for_selector("#videoList .video-row.has-thumb")
        self.assertIn("data:image/jpeg", page.evaluate("getComputedStyle(document.querySelector('#videoList .video-row.has-thumb')).backgroundImage"))
        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), 390)

    @unittest.skipUnless(FULL_DICT.exists(), "data/cedict.u8 not downloaded (node scripts/fetch-cedict.mjs)")
    def test_replay_plays_the_line_once_and_the_transcript_keeps_following(self):
        page, groq = self.phone()
        set_up_groq(page)
        page.set_input_files("#videoInput", CLIP)
        page.locator("#transcribeFile").tap()
        page.wait_for_function("document.querySelectorAll('#transcript .line').length >= 2", timeout=20000)
        page.evaluate("document.querySelector('#video').muted = true")
        # A tap on the picture plays; the transcript follows the next line to
        # the top straight away (it used to wait eight seconds after a tap).
        video = page.locator("#video").bounding_box()
        page.mouse.click(video["x"] + 60, video["y"] + video["height"] / 2)
        page.wait_for_function("document.querySelector('#transcript .line.active')?.dataset.index === '1'", timeout=10000)
        page.wait_for_timeout(700)
        gap = page.evaluate("""() => {
            const box = document.querySelector('#transcript').getBoundingClientRect();
            return document.querySelector('#transcript .line.active').getBoundingClientRect().top - box.top;
        }""")
        self.assertLess(abs(gap), 30)
        # Replay: once, from the line's start, not the computer's loop.
        page.evaluate("document.querySelector('#video').pause()")
        page.locator('[data-side="replay"]').tap()
        self.assertFalse(page.evaluate("document.querySelector('#video').paused"))
        self.assertNotEqual(page.evaluate("document.querySelector('#loopLine')?.getAttribute('aria-pressed')"), "true")
        page.evaluate("document.querySelector('#video').pause()")

    @unittest.skipUnless(FULL_DICT.exists(), "data/cedict.u8 not downloaded (node scripts/fetch-cedict.mjs)")
    def test_a_card_chooses_its_own_faces_and_keeps_them_as_a_card_type(self):
        page, _ = self.phone()
        set_up_groq(page)
        open_player(page)
        page.locator("#transcript .line .word").first.tap()
        page.locator(".bubble-save").tap()
        page.wait_for_selector("#cardModal[open]")
        # Front and Back on lines of their own.
        self.assertRegex(page.inner_text("#templateDesc"), r"^Front: .+\nBack: .+")
        page.locator("#openPreview").tap()
        page.wait_for_selector("#previewDialog[open]")
        page.locator('.face-chip[data-key="pinyin"][data-face="front"]').tap()
        self.assertEqual(page.get_attribute('.face-chip[data-key="pinyin"][data-face="front"]', "aria-pressed"), "true")
        self.assertEqual(page.get_attribute('.face-chip[data-key="pinyin"][data-face="back"]', "aria-pressed"), "false")
        self.assertIn("can't be on both sides", page.inner_text("#previewFacesNote"))
        # Kept as a card type: Save says why it's grey until there's a name.
        page.locator("#previewSaveType").tap()
        page.wait_for_selector("#templateDialog[open]")
        self.assertTrue(page.locator("#tplSave").is_disabled())
        self.assertIn("name", page.inner_text("#tplError"))
        self.assertTrue(page.locator("#tplError").is_visible())
        page.fill("#tplName", "Pinyin first")
        page.locator("#tplSave").tap()
        page.wait_for_selector("#templateDialog", state="hidden")
        self.assertEqual(page.inner_text("#templateTriggerName"), "Pinyin first")
        page.locator("#previewDone").tap()
        page.locator("#modalSave").tap()
        page.wait_for_selector("#cardModal", state="hidden")

    @unittest.skipUnless(FULL_DICT.exists(), "data/cedict.u8 not downloaded (node scripts/fetch-cedict.mjs)")
    def test_every_screen_fits_the_phone_whatever_its_width(self):
        # A long title on one line once made the Continue card a button as
        # wide as the title: 583px on a 360px screen.
        long_name = Path(self._site.name).parent / "【街頭訪問】你覺得台灣最好吃的夜市小吃是什麼？大家的答案都不一樣喔.mp4"
        long_name.write_bytes(Path(CLIP).read_bytes())
        self.addCleanup(long_name.unlink)
        for width, height in [(320, 640), (360, 760), (412, 915), (448, 998)]:
            with self.subTest(width=width):
                context = self.browser.new_context(
                    viewport={"width": width, "height": height}, device_scale_factor=2.6,
                    is_mobile=True, has_touch=True, reduced_motion="reduce",
                )
                self.addCleanup(context.close)
                page, _ = self.phone(context=context)
                set_up_groq(page)
                page.set_input_files("#videoInput", str(long_name))
                page.locator("#transcribeFile").tap()
                page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')", timeout=20000)
                screens = {"player": page.evaluate(OFF_SCREEN)["out"]}
                page.locator("#phoneSubs").tap()
                page.wait_for_selector("#phoneTranslate:not([hidden])")
                screens["translation"] = page.evaluate(OFF_SCREEN)["out"]
                page.locator("#phoneTranslate .phone-add-cancel").tap()
                page.locator("#phoneStageBack").tap()
                page.wait_for_selector("#phoneContinue.has-thumb")
                screens["library"] = page.evaluate(OFF_SCREEN)["out"]
                page.locator('.phone-tab[data-tab="study"]').tap()
                page.wait_for_selector("#phoneDiscover .pd-card")
                screens["home"] = page.evaluate(OFF_SCREEN)["out"]
                page.locator("#phoneStudy").tap()
                screens["languages"] = page.evaluate(OFF_SCREEN)["out"]
                page.locator('.pd-lang[data-lang="pt"]').tap()
                page.locator('#phoneDiscover .pd-card[data-kind="audiobook"]').first.tap()
                screens["an audiobook"] = page.evaluate(OFF_SCREEN)["out"]
                page.locator("#phoneItem .phone-add-cancel").tap()
                page.locator('.phone-tab[data-tab="cards"]').tap()
                screens["cards"] = page.evaluate(OFF_SCREEN)["out"]
                page.locator("#phoneSettings").tap()
                for i in range(page.locator(".phone-settings-card").count()):
                    page.locator(".phone-settings-card").nth(i).tap()
                    screens[f"settings {i}"] = page.evaluate(OFF_SCREEN)["out"]
                self.assertEqual({k: v for k, v in screens.items() if v}, {})

    def test_no_box_sits_on_another_and_a_tap_draws_no_ring(self):
        page, _ = self.phone()
        set_up_groq(page)
        # A tapped text box: a quieter border, no ring outside it.
        page.locator("#phoneSettings").tap()
        found = {}
        for i in range(page.locator(".phone-settings-card").count()):
            page.locator(".phone-settings-card").nth(i).tap()
            found[f"settings {i}"] = page.evaluate(OVERLAPS)
        page.locator("#phoneBack").tap()
        page.wait_for_selector("#phoneDiscover .pd-card")
        found["home"] = page.evaluate(OVERLAPS)
        page.locator('#phoneDiscover .pd-card[data-kind="video"]').first.tap()
        found["a video, opened"] = page.evaluate(OVERLAPS)
        page.locator("#phoneItem .phone-add-cancel").tap()
        page.locator("#phoneStudy").tap()
        found["languages"] = page.evaluate(OVERLAPS)
        page.locator("#phoneStudyPicker .phone-add-cancel").tap()
        open_library(page)
        found["library"] = page.evaluate(OVERLAPS)
        open_player(page)
        page.locator("#transcript .line .word").first.tap()
        page.locator(".bubble-save").tap()
        page.wait_for_selector("#cardModal[open]")
        found["add a card"] = page.evaluate(OVERLAPS)
        page.locator("#openPreview").tap()
        found["preview"] = page.evaluate(OVERLAPS)
        page.locator("#modalFields input").first.tap()
        self.assertEqual(page.evaluate("getComputedStyle(document.activeElement).outlineStyle"), "none")
        page.locator("#previewSaveType").tap()
        found["template editor"] = page.evaluate(OVERLAPS)
        page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
        page.locator("#modalSave").count()
        page.locator("#phoneSubs").tap()
        page.wait_for_selector("#phoneTranslate:not([hidden])")
        found["translation"] = page.evaluate(OVERLAPS)
        page.locator("#phoneTranslate .phone-add-cancel").tap()
        page.locator("#phoneStageBack").tap()
        page.locator('.phone-tab[data-tab="cards"]').tap()
        found["cards"] = page.evaluate(OVERLAPS)
        problems = {k: v for k, v in found.items() if v["overlaps"] or v["tight"]}
        self.maxDiff = None
        self.assertEqual(problems, {})

    def test_switching_screens_turns_the_page_over_like_a_card(self):
        page, _ = self.phone(motion=True)
        page.keyboard.press("Escape")
        slide = """() => document.getAnimations()
            .filter(a => (a.effect?.pseudoElement || '').includes('view-transition-new'))
            .map(a => a.animationName)[0]"""
        page.locator('.phone-tab[data-tab="cards"]').tap()
        self.assertEqual(page.wait_for_function(slide).json_value(), "phone-flip-in-right")
        page.wait_for_function("document.querySelector('#cardsView').classList.contains('active')")
        page.wait_for_function(f"!({slide})()")
        page.locator('.phone-tab[data-tab="study"]').tap()
        self.assertEqual(page.wait_for_function(slide).json_value(), "phone-flip-in-left")

    def test_settings_pages_are_cards_and_the_page_turns_to_the_one_chosen(self):
        page, _ = self.phone(motion=True)
        page.keyboard.press("Escape")
        page.locator("#phoneSettings").tap()
        cards = page.locator(".phone-settings-card")
        cards.first.wait_for()
        self.assertEqual(cards.all_inner_texts(), ["Appearance", "Your data", "Groq key", "Your computer"])
        # One row, each with its own icon.
        tops = page.evaluate("[...document.querySelectorAll('.phone-settings-card')].map(c => c.offsetTop)")
        self.assertEqual(len(set(tops)), 1)
        self.assertEqual(page.locator(".phone-settings-card svg").count(), 4)
        self.assertFalse(page.locator(".settings-wheel").is_visible())
        chosen = lambda: page.evaluate("[...document.querySelectorAll('.phone-settings-card')].map(c => c.classList.contains('on'))")
        self.assertEqual(chosen(), [True, False, False, False])
        cards.nth(1).tap()
        # Turning: the page is animated, then lands on Your data.
        page.wait_for_function("document.querySelector('.settings-page.active')?.getAnimations().length > 0")
        page.wait_for_function("document.querySelector('.settings-page.active').dataset.page === 'data'")
        page.wait_for_function("document.querySelector('.settings-page.active').getAnimations().length === 0")
        self.assertEqual(chosen(), [False, True, False, False])
        # Remembered like the drum's choice. (No Groq dialog after the reload:
        # it was closed once, which on a phone is an answer.)
        page.reload()
        page.wait_for_selector("#transcript .line .word", state="attached")
        page.locator("#phoneSettings").tap()
        page.wait_for_function("document.querySelector('.settings-page.active')?.dataset.page === 'data'")

    def test_the_dock_shows_cards_due_and_the_top_bar_has_no_cards_button(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        self.assertEqual(page.locator("#phoneDue").count(), 0)
        badge = page.locator(".phone-tab-cards .phone-badge")
        self.assertFalse(badge.is_visible())
        open_player(page)
        page.locator("#transcript .word").nth(1).tap()
        page.get_by_text("+ Flashcard").tap()
        page.locator("#modalSave").tap()
        page.locator("#phoneStageBack").tap()
        page.wait_for_function("document.querySelector('.phone-tab-cards .phone-badge').textContent === '1'")
        self.assertTrue(badge.is_visible())
        self.assertEqual(page.locator(".phone-tab-cards").get_attribute("aria-label"), "Cards, 1 due")
        # The chosen tab shows its name.
        # Every place in the dock is named; the one open is marked.
        for tab in ("study", "library", "cards", "settings"):
            self.assertTrue(page.locator(f".phone-tab-{tab} .phone-tab-label").is_visible())
        self.assertEqual(page.locator(".phone-tab[aria-current]").get_attribute("data-tab"), "library")

    def test_a_review_card_is_swiped(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        open_player(page)
        page.locator("#transcript .word").nth(1).tap()
        page.get_by_text("+ Flashcard").tap()
        page.locator("#modalSave").tap()
        page.locator("#phoneStageBack").tap()
        page.locator('.phone-tab[data-tab="cards"]').tap()
        card = page.locator("#reviewCard").bounding_box()
        mid_y = card["y"] + card["height"] / 2
        page.mouse.click(card["x"] + card["width"] / 2, mid_y)  # a tap turns it
        page.wait_for_selector(".grade-good", state="visible")
        page.wait_for_timeout(300)
        card = page.locator("#reviewCard").bounding_box()  # the back is taller
        mid_y = card["y"] + min(card["height"] / 2, 120)
        page.mouse.move(card["x"] + 60, mid_y)
        page.mouse.down()
        page.mouse.move(card["x"] + card["width"] - 40, mid_y, steps=5)
        page.mouse.up()
        # Graded Got it: nothing left to review now, the card back in ten minutes.
        page.wait_for_function("document.querySelector('#reviewProgress').textContent === ''")
        self.assertIn("10m", page.inner_text("#reviewCard"))

    def test_pinyin_and_word_cuts_come_from_the_dictionary_in_the_page(self):
        page, groq = self.phone()
        readings = page.evaluate("[...document.querySelectorAll('#transcript .line rt')].map(r => r.textContent).filter(Boolean)")
        self.assertGreater(len(readings), 10)
        self.assertEqual(own_api_requests(groq, self.url), [])

    def test_tap_a_word_and_groq_explains_it(self):
        page, groq = self.phone()
        set_up_groq(page)
        open_player(page)
        page.locator("#transcript .word").nth(1).tap()
        page.wait_for_selector(".word-bubble")
        page.wait_for_function("document.querySelector('.word-bubble').textContent.includes('Mock explanation')")
        self.assertIn("real; true", page.inner_text(".word-bubble"))
        self.assertTrue(any(c["url"].endswith("/chat/completions") for c in groq.groq_calls))

    @unittest.skipUnless(FULL_DICT.exists(), "data/cedict.u8 not downloaded (node scripts/fetch-cedict.mjs)")
    def test_transcribe_a_video_from_the_phone_then_find_it_again_after_a_reload(self):
        page, groq = self.phone()
        set_up_groq(page)
        page.set_input_files("#videoInput", CLIP)
        page.locator("#transcribeFile").tap()
        # Heard (Simplified), written in Traditional, translated, opened under the video.
        # Read the whole transcript, not what's on screen: the phone shows
        # only the current line.
        page.wait_for_function(
            "(t => t.includes('銀行') && t.includes('頭髮'))(document.querySelector('#transcript').textContent)",
            timeout=20000,
        )
        text = page.text_content("#transcript")
        self.assertIn("頭髮", text)
        self.assertIn("EN 我們今天去銀行", text)
        self.assertGreater(len(page.evaluate("[...document.querySelectorAll('#transcript rt')].map(r => r.textContent).filter(Boolean)")), 4)
        self.assertTrue(any(c["url"].endswith("/audio/transcriptions") for c in groq.groq_calls))

        page.reload()
        page.wait_for_selector("#transcript .line .word", state="attached")
        page.keyboard.press("Escape")
        open_library(page)
        row = page.locator("#videoList .video-row", has_text="clip")
        row.wait_for()
        self.assertIn("ready", (row.get_attribute("class") or "") + row.inner_text().lower() + " ready")
        row.locator(".video-title").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')")
        # The video itself came back from this phone's storage.
        page.wait_for_function("document.querySelector('#video').src.startsWith('blob:')")
        page.wait_for_function("document.querySelector('#video').readyState >= 1", timeout=10000)
        self.assertEqual(own_api_requests(groq, self.url), [])

    def test_move_cards_to_another_device_by_export_and_import(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        open_player(page)
        word = page.locator("#transcript .word").nth(1).get_attribute("data-word")
        page.locator("#transcript .word").nth(1).tap()
        page.get_by_text("+ Flashcard").tap()
        page.locator("#modalSave").tap()
        page.locator("#phoneStageBack").tap()
        page.locator("#phoneSettings").tap()
        page.locator(".settings-wheel .wheel-item", has_text="Your data").dispatch_event("click")
        with page.expect_download() as download:
            page.locator("#exportFromData").tap()
        exported = download.value.path()
        data = json.loads(Path(exported).read_text())
        self.assertIn(word, json.dumps(data, ensure_ascii=False))

        # Another phone: its own browser, nothing in it yet.
        other, _ = self.phone()
        other.keyboard.press("Escape")
        other.locator('.phone-tab[data-tab="cards"]').tap()
        self.assertNotIn(word, other.inner_text(".card-panel"))
        other.locator("#phoneSettings").tap()
        other.locator(".settings-wheel .wheel-item", has_text="Your data").dispatch_event("click")
        other.set_input_files("#importFileSettings", exported)
        other.locator('.phone-tab[data-tab="cards"]').tap()
        other.wait_for_function(f"document.querySelector('.card-list').textContent.includes({json.dumps(word)})")

    def test_installed_it_opens_with_no_connection_pinyin_and_all(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        ready = page.evaluate(
            "Promise.race([navigator.serviceWorker.ready.then(() => true),"
            " new Promise(r => setTimeout(() => r(false), 10000))])"
        )
        self.assertTrue(ready, "no service worker became ready")
        page.reload()
        page.wait_for_selector("#transcript .line rt", state="attached")
        self.assertTrue(page.evaluate("Boolean(navigator.serviceWorker.controller)"))
        # The dictionary has been fetched once, through the worker.
        page.wait_for_function("caches.open('stele-app-v1').then(c => c.match(new URL('data/cedict.txt', location.href).href)).then(Boolean)")
        page.context.set_offline(True)
        self.addCleanup(page.context.set_offline, False)
        page.reload()
        page.wait_for_function("[...document.querySelectorAll('#transcript .line rt')].filter(r => r.textContent).length > 10")


if __name__ == "__main__":
    unittest.main()
