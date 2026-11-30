// Linking the phone edition to this computer.
//
// The phone edition is the page with no server behind it (GitHub Pages,
// scripts/build-phone.mjs). It transcribes files through Groq, but it can't
// import a link: yt-dlp is Python, needs ffmpeg and deno, and a browser
// can't read YouTube's pages anyway. So a linked phone hands the link to this
// computer over Tailscale, and copies the finished video and its subtitles
// into its own storage, where it stays usable with the computer off.
//
// Linking is a QR code on the computer (📱 → Phone edition): the phone
// edition's address with `#link=<this computer's ts.net address and the link
// token>` in the hash. A hash never goes to GitHub's server; the page reads
// it, keeps it in localStorage and removes it from the address bar. The
// token opens only gate.mjs's LINK_ROUTES. Deleting
// ~/.local/share/stele/link-token un-links every phone.
//
//   GET /api/link -> { ok: true, name }   (the phone checking it's linked)

import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { linkToken } from "./gate.mjs";
import { sendJson } from "./util.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// "git@github.com:Owner/repo.git" / "https://github.com/Owner/repo" ->
// "https://owner.github.io/repo/" — where .github/workflows/phone.yml
// publishes a checkout's phone edition. "" for anything else.
export function pagesUrl(remote) {
  const m = /github\.com[:/]([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(String(remote || "").trim());
  return m ? `https://${m[1].toLowerCase()}.github.io/${m[2]}/` : "";
}

let cached = null;

// STELE_PHONE_URL when set (a fork published elsewhere), else this
// checkout's GitHub Pages address.
export function phoneEditionUrl() {
  if (process.env.STELE_PHONE_URL) return process.env.STELE_PHONE_URL;
  if (cached === null) {
    try {
      const remote = execFileSync("git", ["config", "--get", "remote.origin.url"], { cwd: ROOT, encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] });
      cached = pagesUrl(remote);
    } catch {
      cached = "";
    }
  }
  return cached;
}

// The phone edition's address carrying this computer's (`tailnetUrl`) and the
// link token, for the QR code. "" when there's no phone edition to point at.
export async function linkUrl(tailnetUrl, { phoneUrl = phoneEditionUrl() } = {}) {
  if (!tailnetUrl || !phoneUrl) return "";
  const offer = Buffer.from(JSON.stringify({ u: new URL(tailnetUrl).origin, t: await linkToken() })).toString("base64url");
  return `${phoneUrl.replace(/#.*$/, "")}#link=${offer}`;
}

export function handleLink(req, res) {
  sendJson(res, 200, { ok: true, name: os.hostname() });
}
