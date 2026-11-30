"""The phone edition linked to a computer: scan the computer's code, paste a
YouTube link, and the computer imports it while the phone keeps a copy.

The computer is faked at its ts.net address (FakeComputer) with the replies
and CORS headers server/gate.mjs gives a linked phone; the gate itself is
tested in test/gate.test.mjs.
"""

import base64
import json
import unittest
from pathlib import Path

from stele_browser import FakeGroq, PhoneEditionTestCase

CLIP = Path(__file__).parent / "fixtures" / "clip.mp4"
PC = "https://pc.tail1.ts.net"
TOKEN = "t" * 43
ID = "0123456789abcdef0123456789abcdef"
SRT = "1\n00:00:00,000 --> 00:00:01,500\n我們今天去銀行\n\n2\n00:00:01,500 --> 00:00:03,000\n頭髮很長\n"


def link_hash(url=PC, token=TOKEN):
    offer = base64.urlsafe_b64encode(json.dumps({"u": url, "t": token}).encode()).decode().rstrip("=")
    return f"#link={offer}"


class FakeComputer:
    CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Content-Length"}

    def __init__(self):
        self.requests = []

    def answer(self, route):
        request = route.request
        path = request.url[len(PC):]
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers={**self.CORS, "Access-Control-Allow-Methods": "GET, POST",
                                               "Access-Control-Allow-Headers": "Content-Type, X-Stele-Link"})
            return
        self.requests.append({"path": path, "token": request.headers.get("x-stele-link"), "body": request.post_data})
        if request.headers.get("x-stele-link") != TOKEN:
            route.fulfill(status=403, headers=self.CORS, json={"error": "Link it again."})
        elif path == "/api/link":
            route.fulfill(headers=self.CORS, json={"ok": True, "name": "desk"})
        elif path == "/api/import-url":
            lines = [
                {"stage": "working", "message": "Downloading…"},
                {"stage": "done", "libraryId": ID, "title": "A YouTube song", "videoUrl": f"/videos/{ID}.mp4"},
            ]
            route.fulfill(headers={**self.CORS, "Content-Type": "application/x-ndjson"},
                          body="".join(json.dumps(l, ensure_ascii=False) + "\n" for l in lines))
        elif path == f"/api/library/{ID}":
            route.fulfill(headers=self.CORS, json={
                "id": ID, "url": "https://youtu.be/abc", "title": "A YouTube song", "videoUrl": f"/videos/{ID}.mp4",
                "subtitles": SRT, "translation": SRT.replace("我們今天去銀行", "We go to the bank today"),
                "words": [], "language": "zh", "translationLanguage": "en", "source": "whisper", "duration": 3,
            })
        elif path == f"/videos/{ID}.mp4":
            route.fulfill(headers={**self.CORS, "Content-Type": "video/mp4"}, body=CLIP.read_bytes())
        else:
            route.fulfill(status=404, headers=self.CORS, json={"error": "no"})


class PhoneLink(PhoneEditionTestCase):
    def linked_phone(self, computer):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3,
                                           is_mobile=True, has_touch=True)
        self.addCleanup(context.close)
        context.route(f"{PC}/**", computer.answer)
        page, groq = self.phone(context=context, hash=link_hash())
        return page, groq, context

    def test_unlinked_the_link_box_stays_hidden(self):
        page, _ = self.phone()
        page.keyboard.press("Escape")
        self.assertFalse(page.locator("#sourceUrl").is_visible())

    def test_scan_paste_a_link_and_keep_the_video_on_the_phone(self):
        computer = FakeComputer()
        page, groq, _ = self.linked_phone(computer)
        # The token left the address bar at once.
        self.assertNotIn("link=", page.url)
        page.wait_for_selector(".toast", state="attached")
        self.assertIn("Linked to your computer", page.inner_text("body"))
        page.keyboard.press("Escape")  # the Groq dialog; links don't need a key
        self.assertTrue(page.locator("#sourceUrl").is_visible())
        self.assertTrue(page.locator("#queueUrl").is_visible())

        page.fill("#sourceUrl", "https://youtu.be/abc")
        page.locator("#queueUrl").tap()
        row = page.locator("#videoList .video-row", has_text="A YouTube song")
        row.wait_for(timeout=15000)
        page.wait_for_function("JSON.parse(localStorage.getItem('stele.sources') || '[]').some(s => s.status === 'ready')", timeout=15000)

        sent = [r for r in computer.requests if r["path"] == "/api/import-url"][0]
        self.assertEqual(json.loads(sent["body"])["url"], "https://youtu.be/abc")
        self.assertTrue(all(r["token"] == TOKEN for r in computer.requests))
        # The token went to the computer and nowhere else.
        for r in groq.requests:
            if TOKEN in json.dumps(r["headers"]):
                self.assertTrue(r["url"].startswith(PC), r["url"])

        # The computer goes away; the video opens from the phone's storage.
        page.context.unroute(f"{PC}/**")
        page.context.route(f"{PC}/**", lambda r: r.abort())
        page.reload()
        page.wait_for_selector("#transcript .line .word")
        page.keyboard.press("Escape")
        row.locator(".video-title").tap()
        page.wait_for_function("document.querySelector('#transcript').textContent.includes('頭髮')")
        page.wait_for_function("document.querySelector('#video').src.startsWith('blob:')")
        page.wait_for_function("document.querySelector('#video').readyState >= 1", timeout=10000)

    def test_settings_show_the_computer_and_unlink(self):
        computer = FakeComputer()
        page, _, _ = self.linked_phone(computer)
        page.keyboard.press("Escape")
        page.locator('button.nav-tab[data-view="settings"]').tap()
        page.locator(".settings-wheel .wheel-item", has_text="Your computer").dispatch_event("click")
        page.wait_for_function("document.querySelector('#computerState').textContent.includes('desk')")
        page.once("dialog", lambda d: d.accept())
        page.locator("#computerUnlink").tap()
        page.wait_for_function("document.querySelector('#computerState').textContent.startsWith('Not linked')")
        self.assertIsNone(page.evaluate("localStorage.getItem('stele.phone.computer')"))
        self.assertIsNone(page.evaluate("document.documentElement.dataset.linked ?? null"))


if __name__ == "__main__":
    unittest.main()
