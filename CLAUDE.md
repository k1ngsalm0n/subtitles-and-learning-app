# CLAUDE.md

Notes for Claude (and future me) working on this repo — especially right after
re-cloning onto a fresh machine.

## What this is

**Stele** — a dependency-free personal web app for
bilingual subtitle study: play local or imported video, show source + translated
subtitles synced to playback, click words to save them as flashcards, and review
with simple spaced repetition. It also comes as a **phone edition** with no
server (GitHub Pages, and an Android app wrapping it) — see "The phone edition"
near the end.

It runs entirely locally. The Node server has **no npm dependencies** (uses only
Node's standard library, hence the near-empty `package-lock.json`). The heavy
lifting — speech-to-text and offline translation — runs through Python.

- **Server:** Node ≥22, `server/index.mjs`, plain stdlib HTTP. Entry: `npm start` → http://localhost:3000
- **Frontend:** static files in `public/`, no build step on the computer (the
  phone edition and the APK are built from them: `scripts/build-phone.mjs`,
  `npm run build:android`).
- **Transcription:** Whisper, run locally through faster-whisper (CTranslate2;
  `openai-whisper` stays installed as a fallback), when a video has no usable
  subtitle track.
- **Translation:** offline, routed per pair — Marian Opus-MT
  (`Helsinki-NLP/opus-mt-zh-en` / `opus-mt-en-zh`, ~310 MB each, fast on CPU)
  for the app's zh↔en pairs, NLLB-200 (`facebook/nllb-200-distilled-600M`) as
  the fallback for other languages. On the CPU (the default) both run through
  **CTranslate2** int8, converted once per model into `~/.cache/stele/ct2`
  (`STELE_CT2_DIR`) on first use; `torch` is the fallback and what a GPU uses.
  Measured on 200 FLORES sentences: NLLB es→en 384 s → 42 s at the same chrF++
  (55.1), Opus zh→en 40 s → 6 s (50.0 → 49.5; float32 49.8 at twice the time).
  A 1,151-line, 42-minute video went from ~7 minutes on every core to 75 s on
  four. `TRANSLATE_ENGINE=torch` forces the old path. That video was in the
  offline translator at all because it is over the chat model's 400 lines. The pairs
  live in `OPUS_ROUTES` (translate.py), one line per (from, to): a model and,
  for multi-target models, a `token` prepended to every sentence as `>>id<<`.
  `opus-mt-en-zh` is one of those and ran without its token for months — it
  wrote Simplified. Given `>>cmn_Hant<<`, it stopped at the first comma
  on 103 of 200 FLORES lines (「我們現在有四個月的老鼠,」) and still mixed in
  Simplified (临床, 公开) on 45 of 100, as NLLB's zho_Hant did; it now gets
  `>>cmn_Hans<<` whatever the app's script (17 of 200 cut; chrF++ 15.7 →
  18.7 after conversion), and every translation
  into Chinese, offline (`in_app_script`) or from the chat model
  (`zhconvert.mjs`), now goes through the transcripts' OpenCC table. `docs/language-models.md` has the model to use per pair.
- **Word lookups:** any OpenAI-compatible chat API (currently free Groq,
  `openai/gpt-oss-120b` — Groq retired `llama-3.3-70b-versatile`, and a dead
  model fails *silently* into the NLLB fallback), falls back to NLLB.
  **Which provider and key** come from `llmConfig.mjs`: chosen in the app's
  "Get clear word meanings" dialog (`public/js/llmsetup.mjs`, opens on first
  visit when nothing is configured, and from Settings → What's running), stored
  in `~/.local/share/stele/llm.json` (0600), or from the `LLM_*` vars in `.env`.
  A choice saved in the app wins over `.env`; "Offline only" is a saved choice
  too, so the dialog doesn't ask again. The dialog sends one tiny request before
  saving, so a bad key or retired model is caught there rather than as a quietly
  worse lookup. Read per call, no restart. `GET /api/llm` never returns the key.
  For Ollama the dialog lists the models actually pulled
  (`GET /api/llm/models`, via Ollama's `/v1/models`, embedding models dropped)
  in a dropdown, preferring a Qwen. That endpoint only asks **loopback**
  addresses — it fetches a URL the page hands it, so anything wider would let a
  page probe the reader's network through the server.
- **The word pop-up has four sections**, in the order a learner builds a
  word up: *Each character* (a Chinese word's characters, each with the
  reading this word gives it and a short CC-CEDICT meaning —
  `characterBreakdown` in lookup.mjs, attached after whichever layer answered;
  行 in 银行 is háng, not xíng), *Together* (the word's meaning), *In this
  video* (the explanation for the clicked line) and *All definitions*. The
  breakdown needs the full CC-CEDICT: `npm run sync` now downloads it to
  `data/cedict.u8` (`SKIP_DICT=1` to skip) — it used to be a separate script,
  so installs ran on the 66-entry seed and most words had no definitions.
  Tuned on every word of the reader's four Chinese videos (317 words, 99
  single characters): CC-CEDICT's shorthand is made readable (`readableDef`:
  `什麼|什么[shen2 me5]` → 什麼 (shénme), in the reader's script, `CL:` →
  "measure word:"); a character's reading is the word's own, else the
  transcript's (the page sends it as `pinyin`), matched by exact tone first;
  asides are dropped, long senses cut to the part matching the word's meaning
  (午 in 中午 → "noon"); variants borrow their target's meaning, name-only
  characters say "surname Wu"; entries filed under the glyph as the other
  script's form are skipped (家 is also 傢's simplified form); and ~15 grammar
  characters get a learner's note by reading (`GRAMMAR`: 麼 me, 著 zhe, 了 le —
  not 了 liǎo; 得 inside 覺得 is a verb ending). Offline, the context ranker's
  "explanation" was the word translated on its own ("What is it?" for both
  什麼 and 吧) and is no longer shown.
- **Other study languages have a dictionary too** (`wiktionary.mjs`): English
  Wiktionary from kaikki.org, cut by `scripts/fetch-wiktionary.mjs` to
  `data/wiktionary-<code>.tsv` (sorted, binary-searched on disk; `npm run
  sync` fetches one per offered language but zh/en, `SKIP_WIKTIONARY=1`). A
  clicked form finds its lemma (falou → falar, from form-of entries and the
  lemma's own tables, two hops at most), a noun its gender and plural; a
  homograph keeps its own meaning first (casa "house", also casar's form).
  `LEMMATISERS` takes a language's own guesser for forms no table lists
  (German: a compound is its last part, Jugendproteste → Protest).
  A reader of another language gets the entry's first English sense
  translated offline (`throughEnglish`): German Wetter 天氣, not the
  translator's 天氣問題 for the word alone. `respell.mjs` writes Whisper's
  text as the language is spelled: medium writes German with Swiss ss
  ("weiss"), and the dictionary decides which words take ß.
- **Pinyin for Traditional text** is read from its Simplified conversion
  (`_pinyin_source` in romanize.py): pypinyin's phrases are Simplified, and on
  the reader's videos 38 of 240 lines read differently, every one a fix —
  覺得 jué de not dé, 彈 tán, 行業 háng, 愛好 hào, and every 著 the particle
  (看著 kàn zhe), which Traditional writes like 著 zhù. A 著 outside pypinyin's
  own 著 words (plus 著名, 著作, 顯著 …, which it lacks) is read as 着.
- **Claude, with no key:** "Claude (your subscription)" is the first choice in
  that dialog. It has no key and no address: `chat.mjs` runs Claude Code's
  headless mode (`claude -p`, no tools, no MCP servers, at most 3 at once, run
  from a temp dir so no CLAUDE.md rides along) on the reader's own Claude plan,
  and returns the reply's JSON exactly where an API's would go — so word
  lookups and line translation are unchanged above that one function. Saving
  it asks one tiny question first, so "not installed" / "not signed in" show in
  the dialog. Measured: a word in 4.4 s (≈2 s of it Claude Code starting; the
  lookup cache makes a repeat 0.05 s), three subtitle lines in 6 s. It can't
  use `--bare`: that mode takes only an API key. `scripts/fake-claude.mjs`
  stands in for `claude` in tests (`STELE_CLAUDE_BIN`).
- **Claude Code is set up from the dialog** (`claudecode.mjs`): choosing
  Claude shows its state with the one next step. *Install* runs Anthropic's
  native installer (`claude.ai/install.sh`, or `install.ps1` on Windows; no
  admin rights) — and `findClaude()` also looks in `~/.local/bin`, because
  that's where the installer puts `claude` and a server started by systemd
  doesn't have it on its PATH: without that, a fresh install still read "not
  installed". *Sign in* starts `claude auth login`, which prints a link and
  waits for the code Claude's page shows ("Paste code here if prompted >"):
  the page opens the link and the reader pastes the code into Stele, which
  writes it to the waiting process; `claude auth status --json` reports the
  result (and the plan) without asking Claude anything. Claude Code needs a
  paid plan (Pro, Max, Team, Enterprise). Both changes are refused unless
  `Host` is loopback, as in tailscale.mjs. `scripts/fake-claude.mjs` plays
  version, status and sign-in too (`FAKE_CLAUDE_DIR` remembers a sign-in;
  `good-code` is the right code), and `STELE_CLAUDE_INSTALLER` replaces the
  installer in tests.
- **A chat model that stops working says so.** Every failure falls back to
  the offline translator quietly, which is how a key deleted on Groq's site
  went unnoticed: lookups just got worse. `chat.mjs` remembers the last
  failure and why (key refused, rate limit, unknown model, no answer), and
  What's running shows it — "stopped working at 15:20" — until an answer
  comes back or a new choice is saved. A translation batch that fails gets
  one more try before the whole video goes to the offline translator.
  DeepSeek has its own entry (`api.deepseek.com`, `deepseek-chat`).
- **Claude prepares each import:** with Claude chosen, every finished import
  is handed to `claude -p` with Stele's own MCP server (`server/mcp.mjs`) in
  the background (`prepare.mjs`, one at a time, `STELE_AUTO_PREPARE=off` to
  stop): it explains the words a learner is likely not to know and fixes stiff
  line translations. The background Claude gets only Stele's five tools
  (`--tools ""`, the five pre-approved, `dontAsk`). Results go to
  `~/.local/share/stele/prepared/<id>.json` (`prepared.mjs`), never into the
  library file: `/api/lookup` answers a prepared word *for the line it was
  prepared in* instantly (`source: "claude-prepared"`), and `GET
  /api/library/<id>` lays Claude's line translations over the import's. The
  Videos list shows "Claude preparing…" / "✦ Claude", offers "Prepare with
  Claude" for older videos, and when the open video finishes, a toast offers
  to reload it. A 37-line song: 22 s, 24 words. The same server works from a
  chat: `claude mcp add stele -- node <repo>/server/mcp.mjs`, then "prepare
  小幸運" or "explain every word in line 12".
- **Line translation:** the same chat API when one is configured
  (`llmTranslate.mjs`), because the offline models transliterate proper nouns
  instead of recognising them ("Herle Golan class" for Helgoland, "the battle in
  the Sea of Japan" for Jutland). Batched 20 lines at a time so neighbouring
  lines give context; the model returns a number→text object so a dropped line
  is caught rather than shifting every later translation onto the wrong cue.
  Falls back to the offline path on *any* doubt — no key, `LLM_TRANSLATE=off`,
  over 400 lines, a bad response, a timeout. Configured in `.env`.
- **An offline translation is redone when the chat model is back**
  (`retranslate.mjs`). An import that can't reach the chat model (Groq's
  per-minute or daily cap, a timeout, a bad batch) still translates offline,
  and the video used to keep that for good: 我的愛好就是刷手機 stayed "My hobby is
  to brush the phone" (刷手機 is scrolling on it; the chat model, an hour later,
  said "scrolling on my phone"). The importer now marks such an entry
  `translatedOffline` (AsyncLocalStorage carries the mark from `translateSrt`
  to `remember`; never when an uploader's lines are in the translation, nor
  past the 400-line ceiling or with "Offline only"), and a sweep redoes marked
  entries one video at a time, between imports: two minutes after startup and
  after such an import, then every 30 minutes. A refusal stops the sweep until
  the next one. A machine-made transcript is checked for misheard words
  first, as Update does: the import that missed the chat model missed that
  check too, and Streettalk kept 請問你今年芳琳 (芳齡) under a translation that
  had been redone. The page shows it when the video is opened from the Videos
  list (a reload restores the session's own copy). `STELE_RETRANSLATE=off`.
  The sweep also checks, once, every machine-made entry not marked
  `transcriptChecked` (imports from before the check existed: an older copy of
  Streettalk still read 芳琳 and 方菱), two a sweep, and translates again only
  the lines it fixed, matched by timing — the rest may be the uploader's.
  Imports set `transcriptChecked` only when every batch was answered
  (`checked` from `fixTranscriptSrt`), and `uploaderTranslation` when the
  uploader's English is in the translation. A fix also carries over to the
  same line said again (`sameLines`). `jsonText` (chat.mjs) takes the *last*
  whole JSON object of a reply: Claude sometimes answers, writes "Wait, 83 is
  unchanged", and answers again, and first-`{`-to-last-`}` threw that batch
  away every time.
- **Update, for a saved video.** With a video from the Videos list open, the
  translate bar's button reads *Update* (`syncTranslateButton`) and posts to
  `POST /api/update/<id>` (`update.mjs`): the saved transcript is checked for
  misheard words again (machine-made sources only, `recheckTranscript` in
  import.mjs), translated again, and both are **saved** into the library entry
  and the session — the plain Translate never saved, so reopening brought the
  import's translation back. A chat model that's set up but doesn't answer
  doesn't hand the job to the offline translator: the reply is a 503 saying
  why, any transcript fixes are kept, and the entry is marked for
  retranslate.mjs. Streettalk, with Claude: 39 s for 162 lines, 5 words fixed
  (芳琳→芳齡, 平感覺→憑感覺, 星星人類→新新人類 among them, all Groq misses), and
  2:22 "brush the phone" became "scrolling on my phone". A From changed by
  hand falls back to translating what's on screen, unsaved.
- **Misheard words are fixed before translating** (`transcriptFix.mjs`). An
  old import of a street interview read 「那你去過哪些國家？」「我目前沒有出過果」 —
  果 (fruit) for 國 (country), same syllable — and translated it "I haven't
  done anything yet". With a chat model configured, every *machine-made*
  transcript (Whisper, OCR, YouTube's speech-recognition captions; never an
  uploader's own track) goes to it 20 lines at a time with 3 lines of context
  either side, and it returns only the lines it would change. Models fix
  well and *reword* too — 芳琳 (misheard 芳齡) became 幾歲, 二十一 became
  二十一歲, "a Sevilla" became "en Sevilla" — so every change is checked
  before it's kept: small (≤35% of the letters), never the inaudible
  placeholder, and **alike**: Chinese must keep the same number of syllables,
  each matching in pinyin with tones dropped (any reading of a polyphone —
  pypinyin reads Traditional 睡覺 as shuì jué — and near pairs like lin/ling;
  `every_reading` in romanize.py); Latin/Cyrillic/Greek scripts diff word by
  word and every changed stretch must be spelled like the one it replaces
  (haber/a ver, should of/should've pass; a/en, ellos/él don't). A Chinese
  fix refused for sound is asked about once more, with the pinyin heard. Allowing one
  added syllable for a character Whisper dropped (從 → 從事) let in more
  rewordings than fixes, so it's refused, as are OCR look-alikes (週未 → 週末).
  `scripts/transcript_fix_eval.mjs` scores it on `transcript_fix_cases.json`
  (zh/en/es dialogues with errors and colloquial controls that must not change,
  plus 78 real lines of that interview). Groq gpt-oss-120b, 2026-11-01: zh 19/25
  fixed, en 12/12, es 9/9, **0 false alarms in 216 correct lines**. Same
  switches as line translation plus `LLM_TRANSCRIPT_FIX=off`, same 400-line
  ceiling; a failed batch is just left uncorrected.

  Groq's free plan allows **8,000 tokens a minute**, which one video's
  translation batches sent together already used up — the second half failed
  at once and the whole video went to the offline translator. `chatJson` now
  takes `patient: true` from imports and translation: a 429 waits out
  `retry-after` (or the `x-ratelimit-reset-*` header), up to 90 s. Word lookups
  aren't patient — someone is waiting on those. There is also a **daily**
  token cap, which a day of eval runs used up; What's running now says
  "daily limit" rather than "rate limit" then, since waiting a minute won't
  help. The prompt's hints name **no example pairs**: given "像 for 向", the
  model turned a correct 像日語 into 向日語 on the first real import — it
  applies a named pair in either direction (`zh-control-xiang` keeps it honest).
- **Listening:** `POST /api/speak` (`speak.mjs`) returns a WAV. Two speeds —
  `rate: "fast" | "slow"`. `speakbuttons.mjs` is the one place that builds the
  pair — a drawn speaker plus the word underneath — and the transcript pop-up
  and *both faces of a flashcard* use it. They used to disagree: the pop-up had
  two speeds and a play mark, a card had one speed and a 🔊 emoji. "fast" is the phrase said
  normally; it is named for the pair, not for being hurried, and is what an
  unrecognised or missing rate means. Each engine expresses speed differently
  (espeak counts words per minute, piper stretches phonemes with
  `--length-scale`, speechSynthesis takes a `rate`), so the app names the
  intent and each engine maps it. Three engines,
  best first: **piper** when a matching `.onnx` voice sits in
  `~/.local/share/stele/voices`, then the browser's own speechSynthesis
  (`tts.mjs`), then **espeak-ng**.

  The order used to put the browser first, on the assumption that its voice was
  better than anything local. On Linux it usually *is* the local one: Firefox's
  list comes from speech-dispatcher, whose only output module is typically
  espeak-ng, so it offers thousands of names that are all the same robotic
  engine — this machine reported 14,805 — and the piper voice on disk was never
  reached. The browser can't detect this about itself, so `GET /api/voices`
  reports which languages have a real voice installed and `tts.mjs` prefers the
  server for those. (Firefox with *zero* voices also happens, which is why the
  server path exists at all; `tts.mjs` used to hide audio entirely in that case.)

  **The Chinese voice is `zh_CN-xiao_ya`, which reads pinyin.** The first one,
  `zh_CN-huayan`, goes through espeak-ng's phonemes, which give tone 1 and
  tone 4 the same symbol (媽 and 罵 arrive identical), so it guessed tones —
  Whisper heard its 中午吃什麼 as 吃神魔, and at the old slow stretch (2.5)
  刷手機 as 雙手擊, 耐心 as 內心; xiao_ya got every test line right at every
  speed. It needs `piper-tts[zh]` (g2pW, ~110 MB, downloaded beside the
  voices). `rankVoices` tries a voice with its own phonemizer (`phoneme_type`
  in its .onnx.json) before an espeak one, and a voice that fails before the
  next; `speak.py` keeps voices loaded (pyworker): 3.4 s on the first press,
  then ~0.15 s, against 2.7 s every press as `python -m piper`. Slow is
  `--length-scale` 2.0 (≈1.8x). The page speaks a text in the language it's
  written in when that clearly differs from the open video's
  (`spokenLanguage` in tts.mjs — a card from another video), and a browser
  voice for Mandarin is never a zh-HK/yue one (Cantonese, listed first on
  some systems).

  Voices are opt-in — `VOICES=1 npm run sync` — and live beside the backups,
  outside the repo, because they are 63 MB each. That step installs
  **piper-tts** as well as the `.onnx` files: the voices are useless without the
  synthesiser, and a missing `python -m piper` fails *silently*, because
  `handleSpeak` treats a failed piper run as "try the next engine" and lands on
  espeak-ng. Left out of the default bootstrap on purpose: it already pulls
  Whisper and NLLB, and the app speaks without them.
- **Pronunciation:** a romanization line shown above the source subtitles — pinyin (Chinese), romaji (Japanese), transliteration (other non-Latin scripts), nothing for Latin-script languages. `server/romanize.py` (pypinyin/pykakasi/unidecode), exposed at `POST /api/romanize`.
- **Tone colours:** the pinyin over each character is coloured by tone
  (`tones.mjs`: 1 red, 2 orange, 3 green, 4 blue, neutral grey — Pleco's
  order), and so is the pinyin in the word pop-up and on flashcards (the Pronunciation and Example pronunciation fields). Read from the tone marks
  (or numbered pinyin); the marks stay, so colour is never the only signal.
  Chinese only — romaji's long vowels look like first-tone marks. The classes
  are always rendered; Settings → Appearance → "Pinyin tone colours" sets
  `html[data-tones="off"]` (stored in `stele.toneColours`, applied in the
  pre-paint script), so switching needs no re-render. Hovering a word, and the
  karaoke sweep, keep its reading's tone colours — only the characters and
  the box take the highlight.
- **Word boundaries:** the same endpoint returns `words` beside `tokens` — the
  line cut into *clickable* units, which for Chinese is a different boundary
  from the per-character pinyin. jieba does the cutting, because the browser's
  `Intl.Segmenter` split 弗里斯兰 into 弗|里斯|兰 and 战列舰 into three, so
  clicking a name looked up a fragment of it. Chinese only; everything else
  sends `[]` and the renderer falls back to `Intl.Segmenter`. Both the frontend
  and `chinese_words()` drop a word list that doesn't reconstruct the line
  exactly, so a bad cut degrades instead of shifting every later word.
  jieba's dictionary is **Simplified**, so Traditional is cut by converting
  with OpenCC `t2s`, segmenting that, and laying the same boundaries back over
  the original — the table is character-for-character, and a conversion that
  changes the length is refused. The words stay made of the on-screen glyphs so
  a saved word matches what was clicked, and the cuts don't move when the
  reader flips script.
  `romanizeSubtitles()` attaches the result by **text**, not array identity:
  translating rebuilds `state.subtitles`, and a screenshot translates itself
  the moment it is read, so identity-matching lost the pinyin whenever
  translation won that race.

**The Videos list: an import queue and a library.** Under the player
(`videos.mjs`). Pasting one link or several (a multi-line paste lands in the
one-line box glued together, so `parseUrls` splits on each `http`) queues
them; they import **one at a time in the background** — each is a full
download and transcription — with no provisional lines, because the
transcript on screen belongs to whatever the reader is studying. A finished
import waits in the list with an "Open" toast instead of replacing the
screen. Every finished import is saved by the server (`library.mjs`,
`~/.local/share/stele/library/<videoCacheId>.json`: subtitles, translation,
word timings, title, duration), so opening a row brings back player and
transcript without importing again, and a card's Replay opens its video *with*
its subtitles. Each entry remembers where playback stopped (`lastTime`). The
queue lives in `state.sources` (statuses `waiting|importing|ready|failed`); an
import cut short by a reload is waiting again on the next load. That restart
is also what a *second tab* does on opening (or a background tab the browser
reloads by itself): tabs share `stele.sources`, so it finds the import marked
importing and starts it again — two Whisper + OCR runs of one video fought for
the CPU (load 114 on 16 cores). So the server keeps the imports in flight by
video (`importKey`: a YouTube link by its id, whatever `?si=` it carries), and
a second request for one already running **joins** it — `progressStream`
replays the latest stage and provisional lines, then sends both pages the same
updates and result. Sources from
before the list have no saved transcript and offer "Import again", keeping
their id so their cards still point at them. The sandbox gets its own library.
Every deletable row also has a checkbox: tick several (shift-click for a range,
or the select-all box in the list's header) and "Delete selected (N)" removes
them together, under one confirmation; one the server can't delete stays listed
and ticked while the rest go. **Delete** (always shown — hiding it until hover
made it unfindable) removes a finished video's
entry, its library file and its downloaded video (`DELETE /api/library/<id>`:
only files named `<id>.*`, the id checked first). Its cards stay — words,
meanings, review history — and lose only Replay; the confirmation says how
many. One still importing can't be deleted (the server can't stop halfway);
waiting and failed ones are just removed from the queue.
**A file from this computer** (the folder button) plays at once, clears the
transcript that belonged to another video, and offers *Transcribe it*: the
page posts the file's bytes to `POST /api/import-file` (a browser can't name a
path, and a path field would let a request read any file), which stores it
beside the downloads as `videoCacheId("file:sha256:<hex>")`, so the same file
chosen twice is one entry, and runs the URL import's own pipeline from the
caption OCR and Whisper step on (`importMedia`, `local`). Audio files skip
OCR. It queues in the Videos list like a link and becomes a normal saved
video; if it's still playing when done, its subtitles open under it where it
is. The file lives only in the page, so a reload fails a queued one with
"choose it again" rather than resuming it (#99).
After changing anything under `server/`, the reader's running app has to be
*restarted*: a page reload picks up new page code, but the old server keeps
answering, so a new endpoint just returns 405 ("the server didn't answer").

**Listening for the language.** Choosing a subtitle track means knowing which
one is the original, and YouTube's metadata often names no language (music
videos, older uploads). When it doesn't, the video has human-made tracks, and
there's no `-orig` speech-recognition track to go by (`needsListening`), the
import runs `transcribe.py --detect` on the downloaded video: the same
three-window vote, on the same small model, that transcription uses. ~10s on
CPU, remembered per URL for the server's life. `spokenBase` trusts a vote of
0.5 or more (measured: a Chinese song 0.64, a news clip 0.99, storm noise
voting "en" at 0.28) and otherwise abstains, leaving #131's title check to
decide. A confident "zh" is passed on as `--language zh`, so transcription
skips its own vote. `pickSourceTrack` never takes an auto-translated track
(`isTranslatedTrack`: `zh-Hans-en` beside `en`) as an original — with the
language now known as zh, the music video's machine-translated Chinese would
otherwise have been studied as its source. Heard as a language the reader
already reads (their translate-bar target) or one Stele can't study, a video
with an uploaded track in an offered language is studied in *that* language
(`studyBase`) — an English song with Chinese lyrics is Chinese study material
for a reader of English, and English study material for a reader of Chinese.
With several human Chinese tracks, all are fetched and the most
purely Chinese one wins (`chineseShare`): a channel's bare `zh` track can carry
pinyin and English on every line.

**YouTube's speech recognition is not the transcript.** When the only
original-language track is YouTube's own (`<lang>-orig`), the import
transcribes the audio instead (`preferWhisper`); that track only names the
language for Whisper and stands in if transcription fails. On eight TED/TEDx
talks against their human transcripts, Whisper small made fewer word errors
on 7 (12.0% against 13.4%), and YouTube's English and Spanish tracks had no
punctuation at all — 110–180-character lines, 15–22 in four minutes. ~20 s
of CPU per four minutes of audio; `STELE_AUTO_CAPTIONS=youtube` keeps the
old path. Uploaders' tracks still come first; Chinese is unchanged.

**The title is not a hint.** Putting the video's title in Whisper's prompt
(`本片標題：…`) was measured and dropped: on the four lyric-checked songs the
character error rate went from 0.22 to 0.25 (one better, two worse), and on a
news clip titled 「小英受邀演講…」 it still wrote 蔣英, while losing a line and an
English word. It only helped where the title *is* the chorus (八方來財).

**The uploader's English over a transcript.** A video with no usable source
track is transcribed, but it may still carry human-made English subtitles (a
Chinese song with the uploader's translated lyrics). Those are fetched beside
the transcription and become the translation. When their timing fits —
`regridToHuman` in captions.mjs, at least half the transcript landing inside
their lines — the Chinese is **re-cut to their lines**: every character gets a
time (Whisper's word timings when they account for the cue one-for-one, spread
evenly otherwise, e.g. OCR'd captions), goes to the uploader line it falls in,
and the cuts are tidied (strays within 0.8s join their line, a Whisper cue
keeps the character or two at its edge, a cut slides up to 3 units to a space).
Chinese outside every line stays as its own cue and is machine-translated; an
uploader line with nothing heard under it gets the（聽不清楚的聲音）placeholder.
When the timing doesn't fit, their lines are hung on Whisper's cues instead
(`preferHumanTranslation`). Words are matched by count, not glyph — Whisper's
are often Simplified while the transcript is Traditional.

The same re-cut applies when the Chinese is the **uploader's own subtitle
track** and they also ship English (`getExistingSubtitle`). The two tracks are
often cut differently — a song's Chinese in two or three short pieces per line
(at odd points: 「我多 / 耐心」), its English one line per lyric — and hung by
overlap, each English line landed on the first piece and left the rest blank,
while English with no Chinese under it (the MV's spoken dialogue) was glued
onto the next lyric. Characters are spread evenly over each subtitle cue (no
word timings), pieces join with no space (a space mid-phrase would split a
word), and an English line with no Chinese written under it is *left out*
(`empty: null`) rather than called unintelligible — the audio was clear, the
Chinese just wasn't written down.

Key server modules: `import.mjs` (URL import via yt-dlp), `transcribe.py`
(faster-whisper), `ocr_captions.py` (burned-in caption OCR via RapidOCR — runs
automatically on URL imports with no subtitle track; a quick frame probe
skips videos with no on-screen text), `zh_convert.py` (subtitles normalised
to Traditional via OpenCC by default; `ZH_SCRIPT=off` keeps the source
script), `lookup.mjs` (word
explanations), `translate.py` / `translateWorker.mjs` (NLLB), `romanize.py`
(pronunciation), `lemmas.py` / `lemmas.mjs` (a language's own analyser for
clicked words whose forms outrun a dictionary's tables — one `LEMMATISERS`
entry per language), `strokes.mjs` (Han stroke order: indexes
`data/graphics.txt` once by byte range and serves
`GET /api/strokes?chars=你好`; degrades to `{}` when the file is absent),
`segment.mjs`, `cookies.mjs`, `backup.mjs`, `device.mjs` (see below). Python
tests in `test/`, JS tests run via `node --test`. CI runs both on every PR —
`.github/workflows/test.yml`, the `test` job, which `main` is protected on,
beside a `browser` job for the Playwright tests. `.github/workflows/phone.yml`
builds the phone edition on every push to `main` (with the full CC-CEDICT and
the stroke data) and deploys it to GitHub Pages.
The Python tests install the locked packages but must never load a model: CI
runs them offline with an empty model cache, so one that does fails there.

**Private addresses are refused twice, and the second one is the real one.**
`rejectPrivateHost` (util.mjs) checks a pasted URL up front, for a quick, clear
error. But yt-dlp resolves names again when it fetches, and follows redirects
and media hosts the up-front check never sees (#19). So
`ytdlp_shim/sitecustomize.py` also loads `address_guard.py` into yt-dlp, which
wraps `socket.getaddrinfo`. Every Python connection path (yt-dlp's own
helper, urllib3, `happy_eyeballs`) connects to exactly what that returns, so
the address checked is the address used. It fails closed: if the guard can't
load, yt-dlp exits. `--downloader native` keeps HLS in Python; live streams,
RTSP/MMS (ffmpeg) and RTMP (rtmpdump) still resolve for themselves. The range
table exists in both languages, and `test/test_address_guard.py` fails if
`isPrivateAddress` and `is_private` disagree on any address. Change both.

**One opinion about the hardware.** `device.mjs` asks the machine what it is —
once per server process, via `health.py` — and every other module reads the
answer from there. It exists because the import path used to *assert* one:
"OCR is CPU-bound, Whisper runs on the GPU", written in a comment and checked
nowhere.

**The intuitive fix for that was wrong, and the measurements are why.** The
obvious reading is that a machine with no GPU has the two passes fighting over
one set of cores and should run them in turn. On a nine-minute video with the
GPU disabled, 6 cores / 12 threads: **concurrent 249.1s, sequential 288.5s.**
Contention is real — queued, Whisper takes 99s and OCR 188s; overlapped, 170s
and 248s — but measured alone OCR wants 6.0 cores and Whisper 3.7, so a
12-thread machine absorbs both and the overlap wins by 39s.

So the deciding variable is not the GPU, it is **how many cores there are to
share**. Splitting a fixed budget between the passes against giving it to each
in turn (3-minute clip):

| cores | concurrent | sequential | winner |
|---|---|---|---|
| 4 | 141.7s | 134.5s | queueing, 5.1% |
| 6 | 114.0s | 115.4s | overlapping, 1.3% |
| 8 | 112.1s | 141.8s | overlapping, 21.0% |
| 12 | 102.1s | 149.0s | overlapping, 31.5% |

`importPlan()` therefore overlaps when there is a GPU (Whisper leaves the CPU
entirely) **or** at least 6 cores, and queues below that — transcription first,
because it streams its segments and OCR first would show nothing until the
whole caption pass finished. `STELE_IMPORT_PLAN=concurrent|sequential` forces
one. The GPU question is asked of **CTranslate2**, not torch — `health.py`
reports torch's answer as `cuda`, but faster-whisper runs on CTranslate2 and
the two can disagree.

**Thread caps were built, measured and dropped.** onnxruntime's own choice beat
every value the knob could set (81s, against 94s at 4 threads, 98s at 8, 107s
at 12 — more threads than physical cores oversubscribes and costs time), so a
cap only buys quiet at the price of speed. `OCR_THREADS` and
`WHISPER_CPU_THREADS` remain on the Python side for anyone who wants that
trade; they are read from the environment and inherited, so nothing plumbs them.

**OCR runs on OpenVINO when it's installed** (`ocr_engine.py`, shared by
caption OCR and screenshots). On a Core Ultra X7 358H, RapidOCR on onnxruntime
took 1.9 s per 640×360 frame against 0.66 s on OpenVINO's CPU device, with the
same text on all 40 frames — and at 1.9 s a 7-minute video spent 17 minutes in
OCR while Whisper, starved of cores, finished only after it. onnxruntime stays
the fallback (it ships with RapidOCR; an OpenVINO that won't start falls back
too), `OCR_ENGINE=onnxruntime` forces it, and What's running shows which one
is in use. `OCR_THREADS` applies to onnxruntime only. Adding OpenVINO to the
lock also meant raising `requires-python` to 3.11: onnxruntime has had no
Python 3.10 builds since 1.24, so 3.10 never actually installed.

Two things that look like they would make an import polite and **do not**:
`taskset` (the OCR pass resets its own affinity — under a 4-CPU mask it still
burned 6.0 cores of CPU time) and `systemd-run --user -p AllowedCPUs` (this
kind of session delegates `cpu io memory pids`, not `cpuset`, so systemd
accepts the property and ignores it). Both silently *appear* to work, which is
how they cost an afternoon.

**Languages.** One table, `public/data/languages.json` — code, display name,
NLLB Flores-200 code. `languages.mjs` imports it as a JSON module (so
`LANGUAGES` stays synchronous), `translate.py` and `llmTranslate.mjs` read it
off disk; all three used to keep their own copy behind a "keep in sync" comment
(#32). It sits under `public/` because the browser fetches it, which is why
`.gitignore` anchors the corpora rule to `/data/` — a bare `data/` matched this
one too. Each row may carry `offered: true` (zh, en, es, pt, fr, de so far),
`whisper` (Whisper's code when it differs — `no` for `nb` — or null),
`ocr` (an OCR model override, or null for none) and `inaudible` (the
placeholder for unclear speech, in the language). With no row offered, all 44
are. Fields sit on the rows rather than in shared lists so languages can be
added in parallel, one line each; `docs/adding-a-language.md` is the
checklist. `server/languages.mjs` and `server/languages.py` are the two
servers' readers of it.

**Study languages: "offered" is the gate.** A language is studyable when its
row is offered, and the import refuses anything else with a message naming
what is (`notOfferedMessage`, HTTP 422) — at transcription (`choose_language`
in transcribe.py, which still lets Chinese win on its looser rules *first*: a
typhoon report votes "en" from the storm bed), and a subtitle track in a
language that isn't offered falls through to transcription so the audio
decides. Every import carries the reader's translate-bar target
(`translateTo`); the translation goes into it, unless it's the study language,
then English — and English goes to Chinese (`translationTarget`, mirrored by
`defaultTarget` in the page). The result carries `translationLanguage`, which
the bar shows when the video opens, and word meanings are asked for in that
language too (`/api/lookup?to=`; with no chat model, a word with no dictionary
entry gets the offline translator's gloss rather than nothing). Chinese-only
by design: Traditional conversion, pinyin/tones, jieba, `regridToHuman`,
bilingual-track splitting, CC-CEDICT (zh→en readers only), and Claude's
background preparation (zh→en imports only: its prompt asks for pinyin and its
line fixes are English, which would overwrite an English video's Chinese).
`WHISPER_MIN_MODEL` (transcribe.py) raises "auto" to a language's minimum
Whisper size, beside the music rule; it is empty until a language needs it.

Detection (`detectLanguage`) covers all 44 — function words for the 30
Latin-script ones plus diacritics for the short inputs, and script tests
elsewhere. It returns `""` rather than guessing, and every caller has a path
for that; it used to answer `"en"` for anything it couldn't place, which sent
Polish through the English model and produced fluent, confident nonsense. The
invariant the tests enforce is *never confidently wrong*, not a hit rate —
abstaining costs a dropdown click, a wrong answer is invisible. Two sentences
per language live in `test/languages.test.mjs`; a language added to the table
without a sample fails the suite.

**Before offering a language, three gates — not one.** Translation quality is
the obvious one and the only one that needs measuring:

- **Translation.** `scripts/flores_eval.py` scores the real pipeline (Opus/NLLB
  routing, noun substitution, batching and all) against FLORES-200, which is
  Meta's own NLLB eval set and is keyed by the same Flores codes the table
  already carries. `--languages de,pl --sentences 100`, results cached per
  language under `~/.local/share/stele/flores` so a 44-language sweep is
  resumable. Reference points: fr→en 61.7, de→en 60.3, zh→en 46.8 (zh goes
  through Opus, not NLLB). Budget ~9 min per language per 100 sentences even on
  the GPU — beam search dominates. chrF++ is implemented in the script rather
  than pulled from sacrebleu, because adding a dep means `uv add` and that
  silently reverts torch to CPU; it agrees with sacrebleu 2.6.0 to 0.0000 and
  `test/test_chrf.py` pins the golden values.
- **Transcription.** Whisper covers 41 of the 44. Esperanto and Irish are
  genuinely absent (`whisper: null`); Norwegian is only a code mismatch, mapped
  by the row's `whisper: "no"`.
- **OCR — the narrowest gate, and the one that fails silently.** The
  recognition model now follows the study language's script (`OCR_BY_SCRIPT`
  in languages.py, the script being the Flores code's suffix): the default
  model (RapidOCR 3.9's PP-OCRv6 multi, which also reads Latin and Japanese)
  for Han, Latin and Japanese, a PP-OCRv5 mobile model for Cyrillic, Arabic,
  Devanagari, Greek, Hangul and Thai, and *none* for Hebrew and Bengali —
  caption OCR is skipped (`no_ocr_model`) and screenshots say so rather than
  return garbage. Caption OCR takes `--language`, screenshots an
  `X-Stele-Language` header; RapidOCR wants enums, not strings, for
  `ocr_version`/`model_type`. The measurements below predate this, on the old
  default: Chinese, Japanese and
  Latin script (including ł, ř, ğ, ș, å, ñ) all read correctly; Vietnamese
  loses stacked tone marks and Hungarian confuses ű/ú. Korean returns nothing.
  Cyrillic, Greek, Arabic, Devanagari, Thai and Hebrew return **plausible
  latin-ish garbage** — Russian "мы должны попробовать" comes back as "Mbl".
  That is non-empty, so it flows downstream and gets translated as if it were
  text. RapidOCR ships separate `cyrillic`/`arabic`/`korean`/`el`/`devanagari`/
  `th`/`latin` recognition models — the ones the table now picks. There is no
  Hebrew or Bengali model at all. `test/test_ocr_engine.py` checks every model
  named against the installed RapidOCR's own list, without downloading.

**One door to the server.** Every `/api/…` request from the page goes through
`api()` in `public/js/backend.mjs`, never `fetch` directly. On a computer it
*is* `fetch`. It exists for the phone edition (no server; see "The phone edition"):
an in-page engine plugged in with `useEngine` answers the same paths. The
engine replies with a real `Response`, not a value, because call sites read
replies their own way — `res.ok`, a 404 meaning "video gone", a 405 meaning
"restart the server", the import's progress stream — and an engine that
speaks HTTP keeps all of that unchanged. A new call to the server goes
through `api()` too.

**One gate in front of every route.** Listening on 127.0.0.1 doesn't keep
other websites out: the reader's own browser can reach the server, so any page
it has open could post to `/api/backup` (twenty junk snapshots rotate away the
real ones) and a DNS-rebinding page could *read* `/api/cookies` or re-point
`/api/llm` at itself, which sent the stored key along with the test request.
`server/gate.mjs` runs before routing (`index.mjs` is a route table): `Host`
must be loopback on our port or this machine's Tailscale name; anything that
changes state must be JSON (except `/api/ocr-image`, whose body is the image)
with an `Origin`, when sent, matching `Host`. A request through `tailscale
serve` — a ts.net `Host`, or any `X-Forwarded-*`/`Forwarded`/`Tailscale-User-*`
header — needs the pairing cookie, set by the `?pair=` token in the phone QR
code (`~/.local/share/stele/pair-token`, delete it to un-pair everything). The
cookie is `SameSite=Lax`, not Strict: a QR code opened from the camera is a
cross-site navigation, and Strict withheld the cookie from the very redirect
that set it, so a freshly paired phone was refused on arrival. Refusals and
pairings from other devices are logged with the browser (never the token) —
"isn't paired" usually means the camera opened a different browser. The
per-handler JSON checks in older modules are now redundant; leave them.
Subprocesses never take user text as argv where it could read as an option:
espeak-ng used to, and the text `-f/etc/passwd` read the file aloud.

**Python stays running where it pays.** `pyworker.mjs` keeps a script alive
behind line-delimited JSON (lazy start, respawn, idle exit), with the one-shot
run as fallback. Romanize went 720 ms → 2 ms a request; translate uses it too
and now gives the model's RAM back after 15 idle minutes. zh-convert was
measured at 55 ms one-shot and left alone. The venv's programs come from
`device.mjs` (`PYTHON_BIN`, `venvTool()`), which knows Windows' `Scripts\*.exe`.
Cookies, the lookup cache and everything else personal live in
`~/.local/share/stele` (0700 folders, 0600 files via `prefs.mjs`'s
`privateDir`/`writePrivate`); `GET /api/cookies` reports only a count.

**Backups.** Cards live only in the browser's localStorage, which a "clear
site data", a private window, or a changed port can wipe. `backup.mjs` takes
the same JSON `Export (JSON)` produces (`POST /api/backup`) and writes it to
`~/.local/share/stele/backups` — outside the repo on purpose, so it
can't be committed or lost with a checkout. `STELE_BACKUP_DIR` overrides.
Twenty snapshots are kept, written temp-then-rename, and a store with no
cards is refused when the newest snapshot has some (an empty payload is what
a corrupted read looks like, and twenty of them would rotate away every good
backup). The frontend's `backup.mjs` posts every 10 minutes when
`storageRevision` has moved and on `pagehide`; "Restore from backup…" in the
card panel menu lists them and merges one back in. Failed localStorage writes
are no longer silent: `setStorageErrorHandler` (state.mjs) reports once per
session and main.mjs turns that into a toast offering Export/Back up.

**Sync.** A phone opening the app over Tailscale is a different browser,
with its own localStorage, so cards made on one device never reached the
other. `server/sync.mjs` keeps a shared copy (`~/.local/share/stele/sync.json`,
0600) and `public/js/sync.mjs` keeps each browser in step with it: changes go
up about a second after they're saved (it watches `storageRevision`, like the
backups, so no edit has to remember to call anything), and the server pings
every other open page over server-sent events (`GET /api/sync/events`) so
they fetch at once; a page that missed it asks when it's looked at again and
every 30s. `syncdata.mjs` is the pure half, tested under Node: nothing on a
card records when it changed, so it *compares* — a hash and a time per item
in `stele.sync`, written straight to localStorage so it doesn't move
`storageRevision` itself. Newest wins per item; ties go to the server's copy
on both sides; a first scan stamps everything 0 so any real edit beats it.
Deletions are tombstones (kept 180 days), and a scan that would delete more
than 20 items *and* half a collection is refused — that's what a wiped
localStorage looks like, and syncing it would delete the same cards
everywhere. Synced: cards, decks and their order (one `deckOrder` item, since
per-deck newest-wins can't express a move), templates, known words, and
*finished* Videos-list entries (a waiting one would be imported twice). Not
synced: appearance, daily counts, the import queue. A browser that already
has cards backs up before its first merge.

**Use on phone.** The 📱 button in the topbar (`phone.mjs`) ends at a QR code
of this machine's Tailscale address, doing whatever is missing on the way:
not installed → install steps; daemon down → the command; signed out → "Sign
in" (`tailscale up`, whose link is answered at once while the process waits on
in the background, and the window carries on by itself once signed in);
HTTPS certificates off → the two admin settings; signed in → `tailscale serve
--bg <PORT>` (tailnet only, never `funnel`), then the code. `server/tailscale.mjs`
reads everything from `tailscale status --json` / `serve status --json`, which
need no password; *changing* anything needs an operator (`sudo tailscale set
--operator=$USER`), and a refusal comes back with that command. Changes are
accepted only when `Host` is loopback — a phone arrives through `serve` with
the ts.net name, and could otherwise switch off the sharing it's connected
through; the button hides itself there too. Settings → "Use on your phone"
shows the same status and is where sharing is turned off. The QR encoder
(`qr.mjs`) is written out, not imported: byte mode, versions 1–40, all four
levels; `test/qr.test.mjs` checks Reed–Solomon against ISO 18004's worked
example and decodes generated codes with `zbarimg` where it's installed.
`scripts/fake-tailscale.mjs` stands in for the CLI in every state
(`STELE_TAILSCALE_BIN`, `FAKE_TS_STATE`, or a `state` file in `FAKE_TS_DIR`
to switch a running sandbox) — it lives outside `test/` because `node --test`
runs every `.mjs` there.

**What's running.** Settings → the last wheel entry, backed by
`GET /api/health` (`health.mjs` + `health.py`). Everything optional in this app
degrades quietly by design — no voice model gives a robotic voice, no LLM key
gives the offline translator, no jieba gives the browser's segmenter — which
keeps it working everywhere but makes a deliberate fallback and a broken
install look identical. This page is the only place that distinguishes them: per
capability, what is actually running, what that costs, and the command to fix
it. `health.py` *imports* each module rather than looking for it, because a
package can be present and still fail to load (a torch wheel built for the
wrong GPU is the usual way). Answers are cached 60s server-side and in
`stele.health` client-side so reopening doesn't spawn Python; "Check again"
sends `?fresh=1` past both. Add a capability here whenever you add a fallback —
a silent one is a bug report waiting to happen.

Two rows carry a `toggle`, because they are a *choice* rather than a defect:
which engine speaks, and whether text goes to a chat model at all. The rest are
missing software, where a switch would be a lie, so they keep their command.
Choices live in `prefs.mjs` → `~/.local/share/stele/settings.json` (beside the
backups, because the server acts on them and they must outlive the browser's
storage), are validated against `ALLOWED` on the way in, and are read *per
call* so flipping one needs no restart. `POST /api/prefs` replies with the
stored state rather than an acknowledgement, so the page can't show a choice
the server refused. Note `/api/voices` carries `prefer` as well as the language
list: an empty list alone means "the browser may speak", which is right for
"Browser voice" and wrong for "espeak-ng" — on a Mac that would hand it to a
system voice, which is neither engine the reader asked for.

**Settings.** One page at a time, chosen from a picker wheel parked in the
middle of the window — `wheel.mjs` is the reusable drum (hidden scrollbar,
snap-to-centre, one row per wheel notch because a notch is ~100px and a row is
44, mouse drag, arrow keys). `createWheel` returns `reveal()`, which callers
must invoke when the view becomes visible: nothing inside `display:none` has
an offsetTop. Nothing else in Settings spins — switches, menus and buttons
only. Appearance carries the accent dial (`appearance.mjs`): six schemes, each
with a dark and a light value since `--accent` has to work on both grounds.
Turning it repaints `.settings-layout` alone so a colour can be judged against
real controls; "Use this everywhere" writes `--accent` onto `<html>` and
persists the id. `setTheme` in main.mjs is the single entry point for the
topbar toggle and the Appearance buttons, and re-resolves the accent because
the theme decides which of the two values applies. Settings panels drop their
frame (`.settings-layout .panel`) — the wheel has no surface either, so the
page reads as one sheet.

**The rename.** The app was called "Miraa-style Language Studio" until it
became **Stele**. Two things carried the old name into places a rename can
destroy, so both have a one-time migration and both are the *only* places the
old name still appears:

- **localStorage keys** were `miraaStudio.*`, now `stele.*`. The copy runs in
  the inline `<head>` script in index.html — ahead of every module, so nothing
  reads a key that hasn't moved yet. One `try` per key: a failed write leaves
  the original where it is rather than deleting it.
- **The backup folder** was `~/.local/share/miraa-studio/backups`, now
  `~/.local/share/stele/backups`, and snapshots were `miraa-backup-*.json`.
  `adoptLegacyDir()` in server/backup.mjs moves the folder and renames the
  files inside it, once, before anything reads them — and only when
  `STELE_BACKUP_DIR` is unset, since a custom folder is the user's business.

Don't "tidy away" either legacy constant until you're sure no install still
has the old keys or folder.

main.mjs calls `init()` at the **end** of the module, not the middle: function
declarations hoist but `const`s don't, and opening straight into Settings
called `renderDataPanel()` before `ESTIMATED_QUOTA` had been evaluated. That
threw, and the rest of `init` — including the first-paint `data-view` cleanup —
never ran.

Flashcards (frontend): `carddata.mjs` is the pure data layer (field registry,
built-in templates/decks, flattening, legacy migration — tested under Node),
`cardface.mjs` the single shared face renderer (preview/review/list all use
it), `cardmodal.mjs` the add/edit modal, `templates.mjs` template CRUD +
editor, `portability.mjs` versioned JSON import/export + Anki TSV,
`strokes.mjs` (frontend) the stroke chart/animation renderer, `tts.mjs`
speechSynthesis feature detection. A built-in **Fill in the blank** card type
hides the word in its own example sentence (`cloze` field, via `blankOut`: one
＿ per Chinese character) with the sentence's translation as a hint, and marks
it on the back (`clozeAnswer`, drawn by cardface). `cardProblem` refuses one
whose word isn't in its example, and the picker hides it once word and example
are known not to match. For that to work the example is saved as shown on
screen (`displayText`), the same glyphs as the clicked word. Cards keep `front`/`back` as flattened
plain strings for backward compatibility; each card carries its own
`frontFields`/`backFields` copies so template edits never rewrite cards.
`npm run sync` also downloads the Make Me a Hanzi `graphics.txt` (~30 MB,
gitignored; `SKIP_STROKES=1` to skip; attribution in README).

**Recognise cards.** The built-in card (id `tpl-default`, now named
Recognise) asks about the word *where it was met*: the front is its sentence
with the word marked (`context`; the word alone without one) and a button
that plays the line from its video (`clip`, `clip.mjs`: a hidden `<video>`
seeking to `sourceTime`–`sourceEnd`); the back adds the word's audio, reading,
meaning, each character (`characters`, from `/api/glosses` with
`characters: true`) and the sentence's translation. It replaced a bare word on
the front, which is the hardest way to remember one. The review is "Show
answer", then **Forgot / Got it / Easy** (Hard is still in the scheduler, not
on screen); Space shows the answer and then means Got it. **A front never
shows an answer**: `ANSWER_FIELDS` (reading, meaning, the sentence's
reading/translation, characters) may not be on both faces — the reader had
made a template, "All", with every field on both, so the front gave the card
away. `validateTemplate` refuses that, `frontFieldsOf` leaves them off any
older card's front, and `migrateCard` turns such cards, and the old
bare-word Default, into Recognise cards with their review history. That
migration also runs on cards arriving by sync (sync.mjs), since a fresh
browser gets every card that way. **Cards are repaired on startup**
(`cardrepair.mjs`): a missing meaning or reading comes from the dictionary
(耐心 had neither), a reading that is none of the word's dictionary readings
is replaced (交流 "liú jiāo", from a chat-model answer — `/api/lookup` now
drops such a reading too, `isReadingOf`), and a card whose Videos-list entry
is gone is matched to the video whose transcript has its sentence — the same
letters, the sentence inside a re-cut line, or up to a tenth of it changed by
the misheard-word fix — and placed again. All ten of the reader's cards
pointed at a deleted entry (the video had been deleted and imported again),
so Replay had gone nowhere. A card whose word had been cut off its sentence
takes the whole line and its translation. Every card's sentence is completed
from its line too (`completeSentences`, once per card — `sentenceChecked`): a
sentence that is only part of its line takes the whole line (耐心 had kept
「耐心 請你等著瞧」 of 「我多耐心 請你等著瞧」), a missing translation comes from the
line's (♫ dropped; the sample lesson's for a card made from it), a missing
reading from `/api/romanize`, and a reading run together by a chat model
("shuǐpíng") gets the dictionary's spaces.

**Recall: writing the word.** Once a Recognise card is known — its next
review a week or more away (`RECALL_AFTER_DAYS`, about the third Got it) —
it asks the other way round (`reviewMode` in carddata.mjs): a sentence with
the word missing, its translation as the hint, and a box the reader writes
the word into **in characters**, with whatever keyboard they use. Pinyin vs
zhuyin is the keyboard's choice, not the app's, and picking among its
candidates (交流, not 腳流) is part of the test. `checkAnswer` takes either
script, position by position (頭发 is 頭髮), says "Almost" for one wrong
character, and the outlined grade (what Space does) is Got it for right or
almost, Forgot otherwise. A Forgot halves the interval, which brings the card
back to Recognise. A 💡 Hint button shows the word's meaning, only when asked for.
Fill in the blank cards are Recall from the start. The
Replay and stroke buttons stay off a Recall question: both show the word.
**Listen** comes after: from a month apart (`LISTEN_AFTER_DAYS`), every other
review (even `reps`) the sentence is only *heard* — said once when the card
comes up, ▶ Play / ▶ Slowly again — and the reader writes the word they caught
in it, its meaning shown as the hint (which word to listen for); the reviews between stay Recall. The video's own
line plays from the video (a real voice) at normal speed; a new sentence, and
every slow one, is the app's voice, so Listen wants piper (`VOICES=1 npm run
sync`), not espeak-ng. No sentence: Recall by meaning instead.

The sentence is a **new** one where it can be (`recallSentence`, a different
one each review): after a few reviews the video's line is remembered as a
line, and the blank fills itself. `POST /api/sentences` (`sentences.mjs`) asks
the chat model for five short ones and keeps those that pass: the word whole
in jieba's cut (改行 is not in 修改行程), at most 14 characters, not the
video's line, every other word common (`MIN_FREQ` 400 in jieba's dictionary,
`freqs` from romanize.py; a pair jieba made up counts as its rarest
character) or known to the reader, the same sense, the word's script and
full-width punctuation, and the app's own pinyin. The page asks once per card
and keeps them on it (`sentences`, `sentencesAt`; they sync), in the
background after the startup repair, only for cards close to Recall
(`cardsentences.mjs`, interval ≥ 3 days, 20 a session) so a big deck doesn't
spend a free plan's day. No chat model: the video's line. On the reader's
cards, Claude: four sentences a word in ~5 s, all usable.

**Finding a card's word in its video.** `server/locate.py` (`POST
/api/locate`) listens to a card's stored video once — word-timed segments
from `transcribe.py`, cached in `~/.local/share/stele/locate` keyed by file
name, size and mtime, so later lookups are instant — and finds each card's
word *inside its example sentence*: every occurrence scored by how well its
surroundings match the sentence (a word sung five times is the one in the
right line), ties to the time the card had; a misheard word is placed by
finding the sentence instead; neither convincing returns null and the card
keeps its time. Chinese is compared in Simplified on both sides. Cards get
`wordStart`/`wordEnd` and their line corrected (`cardlocate.mjs`), which also
repairs cards saved before #143 with the playing line's time. Replay lands a
second before the word. (Buttons that played the card's sentence and word
from the video, #143 and after, were tried and removed at the reader's
request: Replay is the one control.) The word pop-up takes the *clicked*
line for a card's text and time — it used to read the active line's time,
which sent Replay to the wrong sentence whenever a word was clicked outside
the line playing. Cards that have never been checked are placed quietly two
seconds after startup (`locatedAt` marks them done). New cards are
placed in the background on save; "Find each word in its video" in the card
menu does every card. The endpoint takes only a stored video's file name
(`/videos/<name>.<ext>`) — the page hands it the path — and runs one
listening job at a time.

**Words to learn.** The "N new words" count beside the transcript search is a
button: it opens every new word of the video (`wordlist.mjs`), the most
repeated first (`rankNewWords`; numbers aren't words, and neither the count
nor the list includes them), each with the reading shown over it, a short
meaning and "I know it". Clicking a word opens the usual pop-up on the line
it first appears in, so a card from the list is the same card as one from the
transcript. The meanings come from `POST /api/glosses` (`glossWords` in
lookup.mjs) — dictionary only, all at once, never the chat model, which would
spend a free plan's day on one click. A word jieba cut that CC-CEDICT lacks is
told by the dictionary words inside it, longest first (`piecesOf`): 英文書 is
英文 + 書 "English + book" rather than three characters' first senses, "hero
+ language + document"; a 過/了/著 or 裡/掉 at the end of one is grammar after
a verb (去過 "to go + have done before", 風裡 "wind + in"), whatever pypinyin
read. A word's meaning skips "measure word:" and "also pr." notes, which stay
under All definitions.

Known words: `knownwords.mjs` decides each transcript word's mark — dimmed when
the reader has said they know it (`stele.knownWords`, set from the word pop-up
or **K** on a focused word), underlined when it has a card, full strength when
it's new — and the toolbar counts the new ones. "Line Known" marks every *new*
word in the active line (saved ones stay saved) and its toast's Undo removes
exactly those (`setWordsKnown` returns what changed). Matching goes through
`savedWordForms`, so knowing 头发 dims 頭髮. Known words ride along in Export
and backups (`knownWords`, optional in a v2 file) and merge as a union.

Spaced repetition: `scheduler.mjs` is a pure minimal SM-2 (grades
Again/Hard/Good/Easy; injectable now/rng; learning steps keep Again cards in
the session; `migrateSchedules` upgrades pre-SM-2 cards). The review queue,
per-deck daily new/review limits, and daily counters live in `state.mjs`
(`getReviewQueue`, `getQueueCounts`, `deckLimits`, `recordStudy`). Stroke
practice: `strokegrade.mjs` is the pure grader (`gradeStroke(drawn,
expectedMedian)` — resample + start/end proximity + direction + shape
distance), `practice.mjs` the Pointer-Events drawing UI that reuses
`strokes.mjs` for data/rendering. Do not change the toy-scheduler assumptions
elsewhere — grading now goes through `applyGrade`/`schedule`. Tests:
`scheduler.test.mjs`, `stroke-grading.test.mjs`, `state.test.mjs`.

## Fresh-machine setup (after a distro reinstall)

Install these with whatever your distro provides (pacman, dnf, apt, brew, …):

- **Node ≥22** and **npm**
- **Python ≥3.11** with the `venv` module (onnxruntime, which OCR needs, has no 3.10 builds since 1.24)
- **ffmpeg** — needed to mux downloaded streams and feed audio to Whisper

Do **not** install `yt-dlp` from the system package manager — the app prefers
`.venv/bin/yt-dlp` and wants it on the nightly channel (the stable release lags
behind YouTube's frequent changes). It's installed via pip below.

The Python side is a [uv](https://docs.astral.sh/uv/) project: the pinned ML
deps (torch/transformers/whisper) live in `pyproject.toml` and are locked in
`uv.lock`. yt-dlp is intentionally *not* in the lockfile (pinning a nightly is
pointless) — install it separately.

```bash
# 1. Clone
git clone https://github.com/k1ngsalm0n/subtitles-and-learning-app.git
cd subtitles-and-learning-app

# 2. Bootstrap the Python env in one shot: uv sync + nightly yt-dlp +
#    the best-fit torch build for this machine's GPU (or CPU if none).
npm run sync

# 3. Config
cp .env.example .env      # then add an LLM key (see below)

# 4. Run
npm start                 # → http://localhost:3000
```

`npm run sync` (`scripts/sync.mjs`) is the one-command bootstrap. It runs
`uv sync`, installs nightly yt-dlp, drops **deno** into the venv (see below),
detects the GPU via `nvidia-smi` and installs the matching CUDA torch wheel over
the CPU build (see GPU section for the mapping), downloads the stroke-order
data, the full CC-CEDICT and a Wiktionary file per offered language (each
skippable: `SKIP_STROKES`, `SKIP_DICT`, `SKIP_WIKTIONARY`), then prefetches the
Whisper (faster-whisper), Opus-MT and NLLB models so the first run doesn't stall
on a multi-GB download (`scripts/prefetch_models.py`). `VOICES=1` adds piper
and its voices. Re-runnable and idempotent. Force a torch choice
with `CUDA_BUILD=cpu npm run sync` or `CUDA_BUILD=cu130 npm run sync`; skip the
model download with `SKIP_MODELS=1 npm run sync`. The manual equivalents are
below if you'd rather run the steps yourself.

**yt-dlp keeps itself current.** `npm run sync` installs the nightly once, and
YouTube starts answering an old copy with HTTP 403 within weeks — nothing in
the failure says "update me". So `server/ytdlp.mjs` checks the venv's copy 30s
after startup and daily: once its version (a date) is a week old it runs the
same `uv pip install -U` sync does, between imports (imports wait for an update
in flight). Only the venv's copy — a yt-dlp on PATH belongs to the system.
`STELE_YTDLP_AUTOUPDATE=off` turns it off. What's running shows the version, its
age, and whether it's the app's own; a venv copy over 30 days old is flagged
only if no update has confirmed it is still the newest (yt-dlp sometimes goes
weeks between nightlies). A missing `.venv` gets its own row there and a
warning at startup, since every Python feature fails separately without it.

**deno** is yt-dlp's JavaScript runtime. YouTube extraction without one is
deprecated and degrades to low-quality formats (capped ~144p) with a
`No supported JavaScript runtime` warning. `npm run sync` downloads the static
deno binary into `.venv/bin/deno`, and `import.mjs` points yt-dlp at it via
`--js-runtimes`. It falls back to any `deno` on `PATH`, then to the degraded
path if neither exists — so the deno step is best-effort and never aborts the
bootstrap. To install it by hand, use the official installer
(`curl -fsSL https://deno.land/install.sh | sh`) or your package manager.

No `uv`? Fall back to `python -m venv .venv && source .venv/bin/activate`, then
`pip install -e .` (reads `pyproject.toml`) and `pip install -U --pre
"yt-dlp[default]"`.

### GPU (optional)

torch is locked to the **CPU** build so the lockfile runs anywhere — the default
PyPI wheel is a CUDA build that bloats CPU-only boxes and, on older GPUs, fails
at runtime. Whisper and `translate.py` auto-select CUDA when it's available, so
to use an NVIDIA GPU just install a matching CUDA wheel over the top after `uv
sync` (this is a local override; leave the lockfile on CPU):

```bash
uv pip install --reinstall-package torch torch==2.12.1 \
  --index https://download.pytorch.org/whl/cu126 --index-strategy unsafe-best-match
```

Pick the CUDA build for your card. Note the **default `cu130` wheel drops older
archs** (min sm_75); a GTX 10-series (Pascal, sm_61) needs the **cu126** wheel,
whose bundled PTX JIT-compiles to sm_61 at runtime — verified working on a GTX
1060. Check with `python -c "import torch; print(torch.cuda.is_available())"`.

**Songs get the medium model on Apple Silicon.** "auto" picks small on a CPU
because bigger models are slow there — but on Apple Silicon CTranslate2 runs
on Accelerate, and on an M1 medium transcribed four songs in 65–88 s against
small's ~85 s while cutting the character error rate against their real lyrics
from 0.28 to 0.22 (better on all four; 10 of 15 known lines of a rap track
against 3). **Music only**: the subtitle audit caught medium dropping whole
passages of speech in both news clips (it wrote 字幕由 Amara.org 提供 over 16 s
of narration), so speech keeps small everywhere. The import passes `--music`
when YouTube's category is "Music" (`isMusic`), which separated every song
tested from every speech video. Other CPUs weren't measured and keep small for
both. `health.py` asks `transcribe._resolve_model` which models will load (both
are shown), and `prefetch_models.py` downloads them — it used to fetch `base`,
which nothing loads. Vocal separation was measured too and dropped: a band-pass
filter and Demucs (htdemucs) each won one song and lost others, averaging worse
than the plain audio (0.30 and 0.33 against 0.28).

`npm install` is effectively a no-op (no third-party deps), but harmless to run.

The two Python pieces are independent: install only yt-dlp if you just want URL
import, only the locked deps (`uv sync`) if you only need local files
transcribed. Restart the server after creating the venv so it picks up
`.venv/bin/yt-dlp` (the binary path is resolved at module load).

The models (~2.4 GB NLLB, ~310 MB per Opus-MT direction, and the Whisper
models) live in `~/.cache/huggingface` and the Whisper cache; their
CTranslate2 conversions go to `~/.cache/stele/ct2` on first use. `npm run sync` prefetches them up front; if you skipped that,
the first translation/transcription downloads them instead and the app appears
to pause while it happens.

## Several Claude sessions at once

The reader often has more than one Claude working on this repo at the same
time, and their changes meet in the running app. Changes made straight on
`preview`, or copied there by cherry-pick from half-merged branches, left
`preview` and `main` disagreeing on 24 commits, with conflicts at every merge.
So every session follows the same path:

1. **Work in your own worktree, on your own branch from a fresh `main`**:
   `git fetch && git worktree add -b <topic> ../stele-<topic> origin/main`.
   Never commit on `preview` and never work in the main checkout
   (`~/Documents/subtitles-and-learning-app`) — that's the running app.
2. **Before opening the PR, catch up**: `git fetch && git rebase origin/main`,
   run `npm test` (and the Python tests if Python changed). Conflicts are
   solved on your branch, where they belong, not on `preview`.
3. **Merge through a PR** (squash), after CI passes.
4. **Then update the app**: in the main checkout, `git fetch && git merge
   --ff-only origin/main` on `preview`, `npm test`, `systemctl --user restart
   stele.service`. If it won't fast-forward, someone committed on `preview`:
   `git merge origin/main` (never reset away their commit) and tell the reader.
   `preview` is only ever `main` plus nothing.
5. **Keep a PR small and about one thing**, and say in it which files it
   touches. Two sessions editing the same big file (`ui.mjs`, `main.mjs`,
   `index.html`, `CLAUDE.md`) both win if each change is short and lands
   quickly; a branch left open for a day conflicts with everything.
6. **No links in a worktree.** Don't symlink `.venv` into one (run Python as
   `~/Documents/subtitles-and-learning-app/.venv/bin/python`, or
   `STELE_PYTHON=` for a sandbox); a committed `.venv` link, merged into the
   main checkout, deleted the real `.venv` twice. `git status` before every
   commit; never `git add -A` blind.
7. **Check nothing is importing before restarting** (no `transcribe.py`,
   `ocr_captions` or `yt-dlp` running): a restart cuts an import off.

## Testing against a running app: the sandbox

`npm run sandbox` (`scripts/sandbox.mjs`) runs the app on port 3100 with
backups, settings, the chat-model key ("Offline only" pre-chosen, so the
first-visit dialog stays shut) and the Videos list's library in a throwaway
folder (deleted on exit), with yt-dlp's self-update off. The reader's
downloaded videos are *linked* into the sandbox's own video folder — the same
files, no copying — so the Videos list's Delete in a test removes only the
link. Word timings and models are shared; a test only adds to them. **Browser tests and audits go there, never to the
reader's app on 3000**: a test browser is a real visitor, its backup scheduler
posted seeded cards into the reader's backup folder, and with twenty snapshots
kept, the junk pushed real ones out. Block `/api/backup` in test scripts
anyway. `.claude/skills/verify/SKILL.md` has the recipe.

## Tests

```bash
npm test                                              # JS unit tests
python -m unittest discover -s test -p "test_*.py"    # Python (venv active)
```

**Browser tests** (`browser-tests/`, Python unittest + Playwright, their own
CI job `browser`) drive the real pages at phone and desktop sizes against a
sandbox on a free port: `PLAYWRIGHT_PYTHON=<a python with playwright> npm run
test:browser`. Playwright is never added to `uv.lock` (see the flores note).

**Phones** (≤700px, "Phones" at the end of index.html's stylesheet): the video
is pinned under the topbar and the transcript is exactly the rest of the screen
tall, below the translate/import controls, so the floating mini player never
starts; play scrolls the page until the transcript is in full view
(`phonelayout.mjs`); the word pop-up and Words to learn rise from the bottom;
touch screens (`hover: none`) lose the keyboard hints and get ≥40px targets.

**Installing to a home screen** (`manifest.webmanifest`, `sw.js`, `pwa.mjs`):
the service worker is network-first for the app's own files and never touches
`/api/`, `/videos/`, range requests or other origins, so online nothing
changes (the server's "no-cache" still shows an edit on the next reload), and
offline the copy from the last visit opens. No file list: main.mjs imports
every module statically, so the first visit caches them all. Browsers allow it
on https or localhost only (Tailscale's address, not a LAN IP). Icons are PNGs
made from `public/icons/*.svg` by `scripts/make_icons.py`.

**The phone edition** (`node scripts/build-phone.mjs`,
served as plain files) has no server. `<html data-edition="phone">` (set by
the build) makes `phone/boot.mjs`, imported first by main.mjs, put
`phone/engine.mjs` behind `api()`: it answers the same paths with the same
replies — Groq's Whisper for `/api/import-file` (files over 25 MB decoded to
16 kHz WAV pieces cut at quiet moments, `audio.mjs`), Groq's chat model for
translation and lookups with the server's own prompts (`public/js/shared/`),
CC-CEDICT for pinyin, word cuts and script conversion (`phone/zh.mjs`,
bidirectional maximum matching; 99.6% of 2,070 characters from the reader's
videos read as pypinyin does, neutral tones and 一/不 sandhi aside), and
IndexedDB for saved videos and their files (`store.mjs`), and a Groq model
that sees for `/api/ocr-image` (`readPicture` in groq.mjs: picked from the
account's own `/models` list, newest Qwen 3.5+ first, since vision models
retire — Llama 4, which it used to want, was shut down in 2026 and every
picture failed with "no model that reads pictures"; a model that turns a
picture away is now skipped for the next (`visionCandidates`, `refusedPicture`); the
picture shrunk to 1600 px JPEG first; lines, `chrome` flags and a box per
line on Qwen's 0–1000 grid, `pictureBox`). With boxes, the player lays each
line's translation **over the picture** (`phone/picturetext.mjs`,
`<html data-phone-picture="translation|original">`): no transcript, the
picture down to an Original / Translation switch, each block in the colour
behind the line and of its letters (`blockColours`, read from the picture),
a little past the model's box (`grow`), the type the biggest that fits; a
tap shows that line's own words. A reading with no boxes keeps the
transcript under the picture. The ＋ in the bottom bar opens a sheet:
a video or audio file, a link, a picture, a photo (`capture`), a copied
picture; pictures go in through `#imageInput`, so the computer's
`readImage` does the rest. The reader's own
Groq key lives in localStorage (`stele.phone.llm`) and goes only to Groq.
**Links go through the reader's computer** (`phone/remote.mjs`,
`server/link.mjs`): yt-dlp can't run in a page, so 📱 → *Phone edition* shows
a QR code of the phone edition's address (`STELE_PHONE_URL`, else the git
remote's GitHub Pages one) with `#link=` the ts.net address and a **link
token** — the hash never reaches GitHub, and the page drops it from the
address bar. A pasted link is then posted to the computer with `X-Stele-Link`
(gate.mjs rule 4: tailnet only, `LINK_ROUTES` only — import-url, a library
entry, its `/videos/` file, `/api/link` — CORS `*` with no credentials, and
preflights answered), its progress passed through, and the entry and video
copied into IndexedDB, so it opens with the computer off. The link token is
its own file (`link-token`; delete it to un-link every phone), apart from the
pairing token, which opens the whole API. `<html data-linked="yes">` shows
the link box (`.link-import`); Settings → Your computer checks and unlinks.
What else needs a computer answers 404 and is hidden (`.computer-only`); backups,
sync and locating don't start. Data moves between devices by Export/Import.
`scripts/serve-phone.mjs` serves a build like GitHub Pages (no CSP — the
computer's `connect-src 'self'` would block Groq); `browser-tests/
test_phone_edition.py` drives it with a fake Groq.

**The phone's look** (the phone edition and so the Android app): `public/phone.css`, which only the
phone build links, and `public/js/phone/shell.mjs`, started by boot.mjs —
"design C, Immersive", the reader's pick of four mockups (after trying A).
Home is **things to learn from** (`phone/discover.mjs`,
`<html data-phone-screen="discover">`): videos, podcasts, audiobooks and music
for the language being studied, from `public/data/discover.json` (a row per
kind, chips for kind and level). A LibriVox audiobook is downloaded by the
phone itself — archive.org sends CORS headers — and goes in through
`#videoInput` and Transcribe like a chosen file, so it needs no computer; a
YouTube video goes to the linked computer through the link box, and
unlinked, the sheet says how to link one. `node scripts/check-discover.mjs`
checks every item is still there (oEmbed for videos, a CORS range request for
recordings). The badge in the top bar (`#phoneStudy`) is the language
studied (`stele.phone.study`); choosing one also tints the app lightly in that
language's flag colours (`--study-*` on `<html>`: a wash behind the top bar,
a stripe, the greeting card — never the reader's accent). The reader's own
videos are the **Library** screen (`data-phone-screen="library"`, the feed
Home used to be), and the player goes back to it for anything just added.
The dock is Home, Library, a raised ＋, Cards with the number due, and
Settings (a card per page); screens turn over like a flashcard; a video plays full screen
(`<html data-phone-screen="player">`, no bars): the picture on top and the
whole transcript under it, scrolling (`#transcript` is the scroll box, so
ui.mjs's following, its pause on a hand scroll, word taps, the karaoke sweep
and the pop-up are the app's own). Scrolled by hand, the line at the top is
marked `.phone-aim` and ▶ starts from it (shell.mjs wraps `video.play`). A
tap on the picture plays/pauses, a swipe up/down on it is the next/previous
line, 简/繁 in the top pills presses the hidden `#zhScriptToggle`, the
language pill beside it (`phone/translation.mjs`) reads the pair in each
language's own script ("ES → EN", "中 → EN") and opens a sheet that translates
into another language (it sets `#translateTo` and presses `#translateButton`,
so a saved video is updated and keeps it), hides the translation, and offers
简体/繁體 whenever Chinese is on screen — a Chinese *translation* counts too
(`translationIsChinese`, `displayTranslation` in zhscript.mjs); Pinyin hides
for a transcript with no reading; a recording with no picture
(`data-phone-media="audio"`, `videoWidth` 0) or nothing loaded (`"none"`)
drops the picture area for the transcript and, for a recording, a play/pause
button between the time gone and the length; and the
side buttons (Replay, Slow, Fast, Pinyin, Save, Words) go through the same
keys and buttons as a computer; Slow and Fast step the speed by ½ between
0.5× and 2× (`stepSpeed`). Pinyin over the picture always takes the dark
theme's tone colours (the player is black in both themes; the light theme's
were dark blue on black). Home's cards show a frame of each video
(`phone/thumbs.mjs`, kept in IndexedDB `stele-thumbs`; YouTube's picture for
a link whose file isn't on the phone). Notes slide away sideways. Type:
Noto Serif for titles and Noto Serif CJK for Chinese, as on the computer —
both ship with Android, nothing is downloaded. **Build the APK with the full
CC-CEDICT**: on the 66-entry seed every line is cut into single characters
and most have no pinyin; `build:android` downloads it when the checkout
hasn't got it (a worktree never has: it's gitignored), because a seed build
did reach a phone. A review card is swiped:
left Forgot, right Got it. **Cards follows the badge**: only the studied
language's cards are reviewed, listed and counted (`state.cardLanguage`,
`inCardLanguage`/`studyCards` in state.mjs; "" — every language — on the
computer). A card keeps its `language` from when it was saved
(`newCardLanguage`: the open video's, unless the word's writing says
otherwise); older cards get it from their video's saved entry, a few
seconds after start (`stampCardLanguages` in shell.mjs), else from their
writing (`scriptLanguage`: Han, kana, Hangul… — Latin text isn't guessed,
"Un día la zorra salió" reads as Italian), else stay in every language. The colours are the computer's: Lantern's warm
browns and amber accent (phone.css sets no palette of its own, only shades
of the same browns for cards and glass), so both editions look like one app.
It was black with an Ochre accent until the reader asked for this. The light theme is daylight, not lamplight turned up (the reader found
it "dirty"): a dark, low-chroma orange reads as brown on a pale ground, and
beige greys and black shadows as dirt. So on the phone it is cream with a
trace of the accent's hue, peach and apricot for the raised shades, a deep
warm brown for text, shadows tinted orange, white notes, lit gradients for
placeholders, and Lantern's light accent is a clear tangerine (#e0560f, white
on it 4:1) instead of #b4610a. WebView
paints its own grey play button on an unstarted video, so the player gets a
blank `poster`; Android reads only `#rrggbb` for the bar colour (android.js
converts).

**The Android app** (`npm run build:android`, `docs/android.md`) is that
build inside a WebView (`android/src/app/stele/MainActivity.java`), built
with the SDK's own tools and no Gradle. It serves the files from the APK on
`https://appassets.androidplatform.net/` (every file type needs a `MIME`
entry, or a module won't run), opens the system file picker, and
`android/web/android.js` — first in `<head>`, Android only — turns Export's
blob downloads into Android's "Save to…" and makes Back close what's open
before it leaves. Its WebView has no `speechSynthesis`, and there's no server
to ask, so the Slow/Fast buttons were silent there: `MainActivity` lends the
page Android's own text-to-speech as `SteleAndroid.speak` (tts.mjs tries it
before the server; the manifest declares the `TTS_SERVICE` query Android 11+
needs to see an engine). `--debug` builds are debuggable (`aapt2
--debug-mode`), so the page can be inspected over adb — Playwright's
`connect_over_cdp` on a forwarded `webview_devtools_remote_*` socket. On a
phone, "Not now" in the Groq dialog is remembered (`stele.phone.llmNotNow`),
and Transcribe with no key asks for one and carries on once it's saved.
**Linking the app to the computer**: a QR code always opens in the phone's
browser, never the app, so the "Phone edition" code linked the browser and
the app never heard of it. On Android the browser's page now offers *Open in
the Stele app* (`appLinkUrl` in remote.mjs, an `intent://` address), which
hands the same offer to `stele://link/<offer>` (the manifest's second intent
filter, `linkOffer` in MainActivity; a running app gets it as a hash change,
which boot.mjs turns into a reload, linked). Verified App Links on the Pages
address aren't possible: `assetlinks.json` would have to sit at the
github.io root, not under the repo's path.
Updates install only when signed with the same key:
`~/.local/share/stele/android/release.jks`, made on the first release
build, outside the repo, to be backed up.

Unit tests don't cover what an import actually produces. After any change to
caption OCR, Whisper or how they merge, audit the **whole** subtitle timeline
of both test videos, saving a baseline before the change and diffing after:

```bash
python scripts/subtitle_audit.py --server http://localhost:3000 --save runs/before
python scripts/subtitle_audit.py --server http://localhost:3000 --save runs/after --baseline runs/before
```

Its flags are questions, not verdicts: read the frames or listen before
changing code. `scripts/transcript_audit.py` answers whether a flagged gap
held speech.

## Conventions / guardrails

- No third-party Node dependencies — keep the server on the standard library.
- URL ingestion is for content you own or are authorized to process; the app does not bypass access controls.
- Secrets live only in `.env` (gitignored). Never commit keys.
