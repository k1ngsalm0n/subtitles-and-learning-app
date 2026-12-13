// Groq, asked straight from the page: the phone version has no server, and
// Groq answers browsers (it sends Access-Control-Allow-Origin: *). One free
// key does everything a computer does with Whisper and a chat model —
// transcription (whisper-large-v3-turbo) and the chat model for meanings and
// translations — on the reader's own account, so nobody else's quota or key
// is involved.
//
// The calls mirror server/chat.mjs: the same JSON-mode request, the same
// patience with a per-minute limit (a 429's wait, up to 90 s, for imports and
// translation), the same plain-language reasons when it fails.

import { jsonText } from "../shared/jsontext.mjs";
import { retryAfterMs } from "../shared/ratelimit.mjs";

export const GROQ = {
  label: "Groq",
  baseUrl: "https://api.groq.com/openai/v1",
  model: "openai/gpt-oss-120b",
  transcribeModel: "whisper-large-v3-turbo",
  keyUrl: "https://console.groq.com/keys",
  needsKey: true,
};

// Groq's free plan takes files up to 25 MB; a little under, for the form's
// own bytes.
export const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;
const RATE_LIMIT_WAIT_MS = 90_000;

export class GroqError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

// Why a reply wasn't an answer, the way What's running words it on a computer.
export async function reasonFor(response) {
  if (!response) return "Groq didn't answer (no connection, or too slow).";
  const said = await response.text().catch(() => "");
  if (response.status === 401 || response.status === 403) return "Groq refused the key (it may have been deleted or expired).";
  if (response.status === 429) {
    return /per day|\b(TPD|RPD|ASD|ASH)\b|daily/i.test(said)
      ? "Groq's daily limit was reached; it resets within a day."
      : "Groq's rate limit was reached; try again in a minute.";
  }
  if (response.status === 404) return "Groq doesn't know that model any more.";
  if (response.status === 413) return "That file is too big for Groq.";
  let message = "";
  try {
    message = JSON.parse(said)?.error?.message || "";
  } catch {
    // not JSON
  }
  return `Groq answered ${response.status}.${message ? ` ${message}` : ""}`;
}

async function send(request, { fetchImpl, patient, sleep }) {
  const attempt = () => fetchImpl(...request()).catch(() => null);
  let response = await attempt();
  // The waits are added up rather than read off the clock, so "at most 90 s
  // of waiting" holds whatever `sleep` is.
  let waited = 0;
  while (patient && response?.status === 429) {
    const wait = retryAfterMs(response.headers);
    if (wait === null || waited + wait > RATE_LIMIT_WAIT_MS) break;
    await sleep(wait);
    waited += wait;
    response = await attempt();
  }
  return response;
}

const defaults = {
  fetchImpl: (...args) => globalThis.fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

// The model's JSON answer as text, or a GroqError saying why not.
export async function chatJson({ key, model = GROQ.model, system, user, patient = false, timeoutMs = 60_000, ...opts }) {
  const { fetchImpl, sleep } = { ...defaults, ...opts };
  const response = await send(
    () => [
      `${GROQ.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      },
    ],
    { fetchImpl, patient, sleep },
  );
  if (!response?.ok) throw new GroqError(await reasonFor(response), response?.status || 0);
  const payload = await response.json().catch(() => null);
  const content = jsonText(payload?.choices?.[0]?.message?.content || "");
  if (!content) throw new GroqError("Groq's answer wasn't the JSON it was asked for.");
  return content;
}

// Whisper on Groq: segments and word timings for one file (≤ 25 MB).
export async function transcribe({ key, blob, filename = "audio.wav", language = "", ...opts }) {
  const { fetchImpl, sleep } = { ...defaults, ...opts };
  const response = await send(
    () => {
      const form = new FormData();
      form.append("file", blob, filename);
      form.append("model", GROQ.transcribeModel);
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "segment");
      form.append("timestamp_granularities[]", "word");
      form.append("temperature", "0");
      if (language) form.append("language", language);
      return [
        `${GROQ.baseUrl}/audio/transcriptions`,
        { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(300_000) },
      ];
    },
    { fetchImpl, patient: true, sleep },
  );
  if (!response?.ok) throw new GroqError(await reasonFor(response), response?.status || 0);
  return response.json();
}

// One tiny request before a key is kept, so a bad key says so in the dialog
// rather than as quietly worse lookups (llmConfig.mjs does the same).
export async function testKey({ key, model = GROQ.model, ...opts }) {
  const { fetchImpl } = { ...defaults, ...opts };
  let response;
  try {
    response = await fetchImpl(`${GROQ.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: "user", content: "Reply with OK." }] }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { ok: false, error: "Couldn't reach Groq. Is this phone online?" };
  }
  if (response.ok) return { ok: true };
  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: "Groq refused that key. Check it was copied whole." };
  }
  return { ok: false, error: await reasonFor(response) };
}

// ── Pictures. Groq's chat models that see come and go: Llama 4 Maverick
// was shut down in March 2026 and Scout in July, and pictures stopped
// being read at all, because nothing else on the list was recognised. So
// the candidates are picked from the account's own model list, best first —
// the newest Qwen 3.5-and-later (every one of them sees), then the rest —
// and a model that turns a picture away is skipped for the next.
const QWEN = /qwen3\.(\d+)/i;
const VISION_PREFERENCE = [QWEN, /muse-spark/i, /llama-4-maverick/i, /llama-4-scout/i, /vision|[-_/]vl\b|-vl-/i];
const qwenVersion = (id) => Number(QWEN.exec(id)?.[1] || 0);
export function visionCandidates(ids = []) {
  const out = [];
  for (const rule of VISION_PREFERENCE) {
    let hits = ids.filter((id) => rule.test(id) && !out.includes(id));
    // Qwen 3.5 was the first that sees; the newest is the one to keep.
    if (rule === QWEN) hits = hits.filter((id) => qwenVersion(id) >= 5).sort((a, b) => qwenVersion(b) - qwenVersion(a));
    out.push(...hits);
  }
  return out;
}
export function pickVisionModel(ids = []) {
  return visionCandidates(ids)[0] || "";
}
let visionList = null;
let visionChoice = null;
async function visionModels({ key, fetchImpl }) {
  if (visionList?.key === key) return visionList.models;
  const response = await fetchImpl(`${GROQ.baseUrl}/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!response?.ok) throw new GroqError(await reasonFor(response), response?.status || 0);
  const ids = ((await response.json().catch(() => null))?.data || []).map((m) => m.id).filter(Boolean);
  const models = visionCandidates(ids);
  if (!models.length) throw new GroqError("Groq has no model that reads pictures on this account right now.");
  visionList = { key, models };
  return models;
}
export async function visionModel({ key, ...opts }) {
  const { fetchImpl } = { ...defaults, ...opts };
  if (visionChoice?.key === key) return visionChoice.model;
  return (await visionModels({ key, fetchImpl }))[0];
}
export function forgetVisionModel() {
  visionList = null;
  visionChoice = null;
}
// A model that can't take a picture (retired, not on this plan, or no eyes
// after all), as opposed to the key, a limit or the connection.
export function refusedPicture(status, said = "") {
  if (status === 404) return true;
  if (status === 403) return !/api key|invalid key/i.test(said);
  return status === 400 && /image|vision|multimodal|modalit|content.*(string|type)|not support|decommission|model/i.test(said);
}

// Where a line sits, as the model gave it, made the computer's OCR box:
// [x, y, width, height] in fractions of the picture. Asked for as Qwen's own
// grounding grid (x1, y1, x2, y2 out of 1000); fractions, or pixels of the
// picture sent when its size is known, are taken too. Anything that isn't a
// box inside the picture is null, and that line just isn't drawn.
export function pictureBox(raw, size = null) {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  let n = raw.map(Number);
  if (!n.every(Number.isFinite)) return null;
  const top = Math.max(...n);
  if (top <= 1) n = n.map((v) => v * 1000);
  else if (top > 1000 && size?.width && size?.height) n = [n[0] / size.width, n[1] / size.height, n[2] / size.width, n[3] / size.height].map((v) => v * 1000);
  let [x1, y1, x2, y2] = n.map((v) => Math.min(1000, Math.max(0, v)));
  if (x2 < x1) [x1, x2] = [x2, x1];
  if (y2 < y1) [y1, y2] = [y2, y1];
  if (x2 - x1 < 2 || y2 - y1 < 2) return null;
  const f = (v) => Math.round(v * 10) / 10000;
  return [f(x1), f(y1), f(x2 - x1), f(y2 - y1)];
}

// The lines of text in a picture (a data: URL), top to bottom, as the
// computer's OCR gives them: { text, chrome, box }. The box is the model's
// own estimate, good enough to lay a translation over the line it came from.
export async function readPicture({ key, dataUrl, language = "", size = null, patient = true, ...opts }) {
  const { fetchImpl, sleep } = { ...defaults, ...opts };
  const lang = language ? ` The text is mostly ${language}.` : "";
  const prompt =
    "Read every line of text in this picture, top to bottom, the way it is laid out." +
    lang +
    " Copy each line exactly as written: the same characters (never switch Traditional and Simplified Chinese), the same punctuation, no translation, no corrections." +
    " Mark a line \"chrome\": true when it is the interface around the content rather than the content itself: a clock, battery, app or menu names, buttons, like/share counts." +
    " Give each line its \"box\": [x1, y1, x2, y2], the tight rectangle around that line's text, in coordinates from 0 to 1000 across the picture's width and down its height." +
    ' Answer with JSON only: {"lines":[{"text":"…","chrome":false,"box":[x1,y1,x2,y2]}]}, or {"lines":[]} when there is no text.';
  const ask = (model) =>
    send(
      () => [
        `${GROQ.baseUrl}/chat/completions`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: prompt },
                  { type: "image_url", image_url: { url: dataUrl } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(90_000),
        },
      ],
      { fetchImpl, patient, sleep },
    );
  // The model that worked last time, else every candidate in turn.
  const tried = new Set();
  let models = visionChoice?.key === key ? [visionChoice.model] : await visionModels({ key, fetchImpl });
  let response = null;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    tried.add(model);
    response = await ask(model);
    if (response?.ok) {
      visionChoice = { key, model };
      break;
    }
    const said = response ? await response.clone().text().catch(() => "") : "";
    if (!response || !refusedPicture(response.status, said)) break;
    // The remembered one stopped working: go through the account's list.
    if (visionChoice?.model === model) {
      forgetVisionModel();
      models = [...models.slice(0, i + 1), ...(await visionModels({ key, fetchImpl })).filter((m) => !tried.has(m))];
    }
  }
  if (!response?.ok) {
    const said = response ? await response.clone().text().catch(() => "") : "";
    if (response && refusedPicture(response.status, said)) {
      forgetVisionModel();
      throw new GroqError("None of Groq's models on this account would read the picture. Try again later.", response.status);
    }
    throw new GroqError(await reasonFor(response), response?.status || 0);
  }
  const payload = await response.json().catch(() => null);
  const content = jsonText(payload?.choices?.[0]?.message?.content || "");
  let lines;
  try {
    lines = JSON.parse(content)?.lines;
  } catch {
    lines = null;
  }
  if (!Array.isArray(lines)) throw new GroqError("Groq's answer wasn't the list of lines it was asked for.");
  return lines
    .map((line) => (typeof line === "string" ? { text: line } : line))
    .map((line) => ({ text: String(line?.text ?? "").trim(), chrome: Boolean(line?.chrome), box: pictureBox(line?.box ?? line?.bbox_2d ?? line?.bbox, size) }))
    .filter((line) => line.text);
}
