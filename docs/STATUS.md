# WILL HILL: PLAYER ONE — full status

**Written for a fresh session or a new chat.** Everything shipped, everything
proposed, everything not done, everything undone, everything on hold.

- Repo: `prodbykctw-max/will-hill-player-one-game`
- `main` is at **`3dec992`** (2026-09-24, PR #18) — HOW TO PLAY is now Will
  Hill's intro bubbles at the start of stage one. Before it, PRs #14–#17 (the
  start-audio and iOS audio fixes) landed on top of the 2026-09-10 build. See
  the top entry of "DONE — shipped and live" below.
- Live: <https://prodbykctw-max.github.io/will-hill-player-one-game/>
- Dashboard: <https://will-hill-dashboard.prodbykctw.workers.dev/> (token
  required — see `docs/HANDOFF.md`)
- Loop bench: <https://prodbykctw-max.github.io/will-hill-player-one-game/bench/>
  (only live if someone has run `tools/build_loopbench.py` since the last
  deploy — see CLAUDE.md, this has been wrong before)
- `gh-pages` is `3b2932b`, deployed 2026-09-24 01:18Z from `main` `3dec992`
  with `tools/deploy.sh` (union: 216 current files, 2 carried from the previous
  generation). Verified against the live site, not assumed: the live
  `index.html` loads `assets/index-Cldol9wK.js`, the same hash as the build
  from `main`, and that live bundle contains the intro's lines and
  `wh_intro_seen`. That exact build was played end to end on `vite preview`
  at phone size before the deploy. (Headless Chromium in the build container
  cannot load the live site through its egress proxy's certificate, so the
  live check is by bundle hash and content.)


## 2026-12-15 — the dead band itself: root-caused, root sized to 100vh in the installed app

The 12-14 fix kept every button above the band, but the band stayed (client
screenshots: title, gameplay at 0m, both with #080a0b from 793pt to 852pt).
12-14's `healViewport()` display-flip did nothing on his phone and is removed.
Cause: WebKit bug 301108. An installed app with viewport-fit=cover +
black-translucent starts with its layout viewport 59pt (status-bar height)
short; rotating regrows it, and our manifest locks portrait, so it never
regrew. CREASE, Store Dash, A Time and Lala Luna Land do not show it (client).
Fix: `@media (display-mode: standalone), (display-mode: fullscreen)` sizes
`html, body` and `#game` to `100vh` (the large viewport = full screen), which
is the documented way to make the view grow on launch (about a second, then a
`resize` event). The Safari tab is unchanged. `reservedBottom()` stays as the
net for the first second and for any iOS build where it does not regrow.
Not yet confirmed on his phone.

## 2026-12-14 — RESTART cut off at the bottom of the installed app: actually fixed this time

Client, iPhone PWA screenshot + 91 s screen recording of SHOWTIME: a solid
#080a0b band from y=793 to the foot of an 852pt screen for the whole
recording, and the RESTART plate cut at the band's top edge. *"The restart
button has been hitting this whole time."*

**Cause.** The band is 59pt, the island/status-bar height, not the 34pt
home indicator. The installed app's view came up 59pt short of the screen
(WebKit standalone bug: innerHeight / visualViewport / 100dvh drop by the
top inset, e.g. after the keyboard closes, and stay there). resize()
stretched the canvas to screen.height anyway, and `reservedBottom()` capped
the unusable strip at 48px on the theory that `canvasH - innerHeight` was
visible screen. The screenshot proves it was not. On top of that, `fit()`'s
final clamp pulled the ending plate back down to the canvas foot whenever
the plate had no crop slack, and this plate has none on an iPhone. The
September entry below admitted the fix was "close to a no-op on that exact
shape" and was never checked on his phone.

**Fix.** `reservedBottom()` is two terms: rows below the visible viewport
(uncapped) plus the home indicator (capped at 48, and only when the view
reaches the physical foot). `fit()` clamps to the safe line, not the canvas
foot (a gap is allowed only inside the hidden strip; it stays flat dark).
Credits SKIP sits above the safe line. `healViewport()` in main.js flips
`display` on <html> with a forced reflow after an input loses focus, on
launch and on return to the app, which makes WebKit re-measure the view.
`tools/harness/bottomsafe.mjs` grades RESTART, SKIP and every title control
against the visible line in 7 shells (2 stuck, 2 healthy PWA, Safari, SE,
Android). It FAILS on the old code (RESTART 21px under the line, as in his
screenshot) and passes on the fix. WebKit run: the stuck iPhone shell
passes. Not yet confirmed on his own phone.

---

## ⚠️ Read this before touching anything

1. **The container has rolled back NINE times.** (Twice in the title-screen session alone — the second one ate an uncommitted tool rewrite AND the plan file, which is why the rule below is now *push after every file write*, not after every chunk.) Local `HEAD` silently reverts
   to an older commit and uncommitted work disappears. The worst one landed
   mid-session on a tree that predated two finished, pushed commits — running
   the merge that had been asked for would have overwritten them with an older
   copy of themselves. **Origin is the only truth.** Before starting:
   `git fetch origin main && git reset --hard origin/main`, and verify the
   reset took (`grep -c skystruct src/world/stages.js` must be 8) before
   trusting the tree. Commit and push after *every* completed chunk.
2. **Never `git add -A` on the `gh-pages` branch.** A sibling project leaked
   private files that way and its history had to be purged. Use
   `bash tools/deploy.sh`, which stages explicit paths and rebuilds
   `gh-pages` as a fresh orphan.
3. **Do not edit his artwork to solve a UI problem.** See "Undone" below —
   tried once and rightly rejected.
4. **Never claim something works without measuring it.** House rule from the
   client, and it keeps catching real bugs — an audio element that reported
   "playing" while silent for weeks, a harness reading its own damage flash as
   backdrop light, a share feature reported dead that was merely slow.
5. **⚠️ EVERY CHECK HERE RUNS IN CHROME. HIS PHONE IS SAFARI.** The blank
   leaderboard shipped green through a full suite and was broken on the only
   device that matters: Chrome resolves a parent sizing itself from a child's
   `aspect-ratio`, Safari returns zero. When a change is CSS layout, assume the
   harness cannot see the bug.

---

## Environment

```
dev server   (nohup npx vite --port 5199 --strictPort > /tmp/vite.log 2>&1 &)
harness      PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.js \
             CHROMIUM=/opt/pw-browsers/chromium-1194/chrome-linux/chrome \
             SEAM_OUT=shots node tools/harness/<name>.mjs
build        npm run build
deploy       bash tools/deploy.sh
```

**Dev URL flags** — URL only, never a button, nothing a player is shown:

| flag | does |
|---|---|
| `?relay=1` | CHAMPAGNE RELAY: no enemies, no pit deaths, aura always lit |
| `?stage=1..4` | start on that stage (one-indexed; out of range → stage 1) |
| `?tod=day` / `night` | force the time of day (the default is **Atlanta's** clock, not the device's — see `timeOfDay()`) |
| `?lb=<url>` | point the leaderboard client at a stub — **DEV BUILD ONLY**, folded to dead code by Vite in production |

Screenshots default to `shots/` (gitignored). Scratch work goes in the session
scratchpad, never the repo root.

---

## DONE — the four fixes below, now merged to main and live (was stale)

⚠️ This section used to say NOT merged, NOT deployed — that stopped being
true once `claude/contest-reg-image-crop-d4y6c0` was merged to main and
`main` deployed as `e1711ca` (2026-09-10). Verified directly against the
live bundle, not assumed: `routeDistance`/`rideTicksFor`, `ENDING_SAFE`,
`resume()`, and `rowsShown`/`tally` are all present in what's actually
being served right now. Left the rest of this section's own detail as
written below — it is still accurate, just no longer "not merged."

Four fixes from the client's phone report (backgrounded PWA audio, the
Buckhead train's speed, RESTART clipped on the ending screen, and the
ending stats reading like a static list instead of a readout). Committed
(`f1d8bf3`, `620ba1e`, `09563dc`).

**1. Backgrounding the PWA left the music playing.** The existing
`visibilitychange` handler only called `pause()`, which swaps the SCREEN to
`'paused'` — and THAT screen has its own music cue, so it kept singing right
through the backgrounding. `audio.js` gets `suspend()`/`resume()`: a
suspended `AudioContext` renders nothing to the destination, silencing
everything on the graph at once. Verified: `ctx.state` flips
running→suspended→running exactly on the visibility toggle.

**2. The L5P → Buckhead train "moves really fast... looks like a glitch."**
Real cause: every MARTA ride swept its whole animation over the same fixed
`RIDE_TICKS` (150, ~2.5s) regardless of route length, and the Buckhead
finale leg (through the Five Points transfer) measures ~495px against
~87-143px for every other leg — 3.5x-5.6x farther in the same window.
`martamap.js` exports `routeDistance()`; `main.js`'s `rideTicksFor()` scales
the ride to it, floored at 1x (no other ride gets shorter — same "don't
touch the other stages" rule as the difficulty rebalance) and capped at 3x
(~7.5s) rather than a literal ~12.5s. Verified live: Buckhead now runs
~450 ticks, every other leg unchanged at 150.

**3. RESTART cut off at the bottom on his iPhone 15 PWA.** Real, previously
unnoticed gap: `title.js`'s plate has carried a `TITLE_SAFE` band since the
PRESS START era, protecting its content from both the status-bar/island
inset and the home-indicator reserve; the ending plate's `still.draw()` call
never passed a `safe` argument at all, so RESTART (baked into the art, same
as PRESS START used to be) got neither. `stillscene.js`'s `fit()` gets the
bottom half of the protection the top already had; `ending.js` exports
`ENDING_SAFE`. ⚠️ **Honest limit, so it is not re-chased as fully solved**:
this plate's ratio was generated to all but exactly match an iPhone's,
which leaves close to zero vertical crop slack at zoom 1 — the fix is
correct and non-regressing (confirmed against the full title suite, 48+15+
176 checks) but is close to a no-op on that exact shape. Measured against
Apple's real 34px home-indicator value (not the harness's 48px stress cap,
which the suite itself calls "a preposterous reading"), RESTART now clears
on iPhone 15 Pro Max, iPhone 15 Pro, and Android/Pixel shapes. A zoom bump
was tried to buy real slack and made it WORSE in a plain browser
(`fit()`'s crop-budget math is derived from the pre-zoom scale, not zoom's
actual output) — reverted; documented in `ending.js` for whoever next
touches `fit()`'s shared crop math, across every still scene, not as an
ending-only patch. **No screenshot from him confirming this specific fix
yet** — the diagnosis is solid (a real, verified gap existed) but has not
been checked against his own device.

**4. The ending stats now read like a digital readout.** Client: "I want
the ending stats to read digitally... accumulating... with a little sound
effects." Every row counts up from zero over 22 ticks on an ease-out curve
— money, distance and time animate their underlying number and format at
every step (SCORE reads "$100", "$4,900", ... "$42,200" on the way up), not
bare digits with the `$`/commas pasted on at the end. `audio.js` gets
`tally(row)`, a short blip climbing a semitone-ish step per row (same trick
`combo()` uses), fired once per row on the exact tick `ending.js`'s
`rowsShown()` says that row started — one clock for the sound and the
paint, so they cannot drift apart. Verified with synthetic stats:
MONEY BAGS genuinely climbs 78→85 mid-screenshot, not a jump cut.

**DONE since (2026-09-25) — the stat block is larger and wider.** He asked
again, which is the sign-off this paragraph was waiting on: *"Can we make the end game stats section wider/larger?"*
His painted lettering is lifted off the wall, scaled 1.3x and put back on a
new footprint (`tools/retouch_ending.py`) — still his letters, not a system
font — and the values follow (`ending.js` ROW_Y / VALUE_X / VALUE_PX). It is
still right-hand, not centred: centring would put it over the WILL HILL /
RESPECT THE CULTURE signs, and "centered" was not in this ask.

**Also NOT done: "where is combo?"** Answered in-conversation, not
code — MAX COMBO exists in the game (HUD `xN COMBO`, the admin dashboard's
own column) but was deliberately left off this specific ending-screen stat
list. When the plate first came back with the standard beat-em-up set
(`ENEMIES DEFEATED / BOSSES DEFEATED / TIME / MAX COMBO / SCORE`), the
client relettered it himself and picked the eight that ship — combo was
one of the ones he dropped. `ending.js`'s own top-of-file comment already
recorded this. It is derivable with no new state if he wants it added as a
ninth row later (every log event carries a timestamp); that would need
either a client repaint (labels are baked in, same constraint as above) or
a code-only ninth line under the existing eight, which is fine but was not
built here — this was a status question, not a request.

---

## DONE — shipped and live

### 2026-11-15 — CREDITS grows out of its button

- **What changed:** motion only. SETTINGS → CREDITS used to close the panel instantly and cut to the credits roll. The roll now grows out of the CREDITS button (the canvas is the view it opens), through the same `glide()` the panel views use.
- **Where:** `src/main.js` (`onShowCredits`), `src/ui/glide.js` (`glide()` now steps aside for an update that closes the panel itself: `panel.close()` calls `cancelGlide()`, which would otherwise skip the very transition it is running inside).
- **Not changed:** the roll, where it ends (the title), and every end state. Reduced motion or no View Transitions: the old instant cut.
- **Verified:** headless Chromium, animations slowed 10x: the morph starts on the CREDITS button's box (89,443 220x29), `screen` is `creditsRoll` after, no `view-transition-name` or `data-glide` left behind; reduced motion runs no transition.

### 2026-11-15 — the panel's screens grow out of the control that opened them (merged as PR #46, `e5197f7`; deployed)

- **What changed:** motion only. OPTIONS and the title's contest banner (and the knocked-down card's ENTER THE CONTEST / LEADERBOARD button) open the panel growing out of that button, and closing it (BACK TO GAME, Escape, the backdrop, NOT NOW on a title-opened form) shrinks it back into the same button. Inside the panel, LEADERBOARD, HOW TO PLAY and SETTINGS grow out of their menu buttons and BACK shrinks into the button that was tapped; ENTER THE CONTEST / SHARE grow the sign-up card and NOT NOW shrinks it back; the privacy policy card grows out of the link that opened it.
- **Where:** `src/ui/glide.js` (new), `src/ui/panel.js` (`enter`, `leave`, `enterForm`, `openPrivacy`/`closePrivacy`, `api.open`/`api.close`), `src/main.js` (`clientRect`, and the `from` rects for the three canvas-drawn openers), `index.html` (`.glide-out` and the `::view-transition-group(glide)` timing).
- **How:** the panel opening and closing animate the real element with Web Animations, so every flag, the pause and `onClose` change in the same tick as before. Swaps between views use View Transitions, so the view's own update lands one frame later; a newer open/close cancels a pending one so a stale view is never re-shown. A closed panel stays painted for the length of the shrink through `.glide-out` (`hidden` is still set immediately and taps pass through).
- **Falls back to the old instant behaviour** when `prefers-reduced-motion: reduce` is on, when the browser has no `startViewTransition`, or when an opener has no button to come from (the start journey's sign-up, the post-run board). There is no reduce-motion switch in the game's own settings, so the OS setting is the only signal.
- **Not changed:** layout, art, copy, sizes and every end state.

---
- **Shipped:** merged to `main` as PR #46 (`e5197f7`) and published with `bash tools/deploy.sh` on 2026-11-15 (`gh-pages` `176199c`). Live check: the page serves the `glide-out` rule.


### 2026-11-15 — leaderboard Worker hardened (PR #45, deployed)

- **Forged score by event type.** The score loop looked event types up with `SCORE_RULES[ev.type]`. A type of `"__proto__"` or `"constructor"` returns a built-in object, so `score` became the string `"0[object Object]..."`. It passed every numeric check (NaN compares false) and sorted above every real score in SQLite. Types are now looked up with `Object.hasOwn`, and only a safe integer reaches D1 (anything else is refused and logged as `score-type`). The live table was checked first: 0 forged rows.
- **Phone length.** Digits are capped at 15 (E.164); a 256 KB "phone" used to be stored on the entrant row.
- **Names.** NFKC first (fullwidth and math-styled letters fold to plain ones), then Latin script only (no Cyrillic or Greek lookalikes), cut by code point so a letter is never split. Accented Latin names still pass.
- **Tests:** 13 new checks in `tools/harness/workerguards.mjs`, all of which fail on the previous Worker; the file is now 49/49.
- **Deployed:** `will-hill-leaderboard` version `9449832f`, 2026-11-15. That deploy also brought the `/status` route live on the public Worker.
- **Game side:** nothing changed; the fix is entirely in `cloudflare/leaderboard-worker.js`.

### 2026-10-19 — closing the contest on the dashboard now hides it in the game

- **Before:** the dashboard switch only gated the Worker's `/submit`. With it off, the game still showed ENTER THE CONTEST and the sign-up form, took phone and email, and every run was then refused with no message to the player.
- **Now:** the Worker answers `GET /status` → `{ ok, open }`, from the same `contestOpen()` `/submit` uses (edge-cached 5s). The game asks on load, on return to the tab and when the network comes back (`refreshContestStatus` in `src/net/leaderboard.js`), and remembers the answer (`wh_contest_open`).
- **While closed:** PRESS START goes straight into a run. The title banner reads CONTEST CLOSED · FINAL BOARD (LEADERBOARD on the short layout) and opens the board. The end of a run goes to the board. The knocked-down card's second button reads LEADERBOARD. The board has no ENTER THE CONTEST button and says "The contest is over. These are the final standings." Gameplay is untouched.
- **Fails open.** No answer (a Worker that predates `/status`, a dropped connection) leaves the last answer standing, and a device that never got one treats the contest as open. Same direction as the Worker's own `contestOpen()`.
- Turning the switch back on brings every offer back on the next load or tab return.
- Tests: `contestclosed` (16, new), `workerguards` now 36 (`/status` reads the switch both ways and carries only ok/open).
- ⚠️ **Needs both deploys.** The game alone changes nothing until the Worker serves `/status` (it fails open). Worker: `npx wrangler deploy -c cloudflare/wrangler.toml` from the client's machine after `git pull`. Game: `tools/deploy.sh`.
- At the time of writing the switch is still ON (D1 `contest_state.open = 1`, 126 players).

### 2026-10-08 — the score ceiling is gone; two lost contest runs restored

- The Worker refused any score over `MAX_LEGIT_SCORE = 70000`. Real players beat it:
  - **Lani: 78,750**, Oct 7 04:47 UTC, a finished game, 19m17s
  - **Chando: 72,400**, Oct 7 15:31 UTC
- Both were recomputed by the server from their own event logs and were well inside the 400/s rate bound. Both were refused as `over-ceiling`.
- A 400 drops the run from the phone's outbox, so neither could resend. The player saw an empty board. Lani posted that the game "glitches every time I make it to Buckhead".
- Matched to the players by their run_stats partial submitted minutes before each refusal, and by location: Montgomery AL on a US network, and the only Aruba player on an Aruba IP. Lani's refusal time is 11:47pm Central, the clock in her screenshot.
- Restored by hand in D1 (`runs.score`, `updated` = the refusal time). The undo values are in the commit message.
- The ceiling is removed from `cloudflare/leaderboard-worker.js` on the client's word ("remove any maximum believable score"). The rate bound, server recompute, event and body caps, origin, honeypots and replay still stand.
- **Why a real run beat a "measured" ceiling.** Buckhead WAS counted: it was re-derived on Sep 1 with all five stages, giving a perfect run of 66,900 (425 bags, 140 enemies), and Buckhead's quota was cut to 25 bags to stay under 70,000. What the count assumed is ONE pass over the map. GET BACK UP (`getBackUp`, 1 per run) restarts the current stage from its beginning with its bags and enemies refilled, and the score carries.
  - Lani was knocked out in Little 5 Points at 394 bags, continued, re-collected L5P's 110 and then Buckhead's 25: 394 + 110 + 25 = **529**, her exact total.
  - So the true ceiling is a perfect run plus one replayed stage, and dying late in a stage then continuing is worth points. That is a design question for after the contest, not a mid-contest change.
- Their `run_stats` partial rows were promoted to the finished runs, so the dashboard's best-run columns match the board. This is what `supersedes` does for a continued run.
  - **Lani: exact.** Her SHOWTIME screen gives 354 bags (plain only), 167 stomps, 12 champagne, 4 potholes and 19:17, and 78,750 − 167×50 solves to 175 doubled bags. Totals: 529 bags, 175 x2, 5 stages.
  - **Chando: score exact, duration approximate.** Duration is the partial plus the wall-clock gap, 549s. The other counts are the partial's, a lower bound.
  - Undo values are in the session notes and the commit message.
- **Buckhead "glitch":** what Lani hit was the ceiling (Buckhead is the only place a run passes 70,000). The manholes there are aligned (hit zone checked against the drawing, day and night) but dense: 23 in Buckhead against 7-13 on every other stage, which is why 59% of Buckhead deaths are manholes against about a third on stage one. That is a difficulty choice, and it is left alone mid-contest.
- ✅ Redeployed 2026-10-08 18:3x UTC from the client's machine (version f188c4fd). The live code was checked through the API: no ceiling, nothing else changed.
- (historical) The ceiling stayed LIVE until the Worker was redeployed: `npx wrangler deploy -c cloudflare/wrangler.toml` from the client's machine. Until then any new run over 70,000 is still refused. Check `rejects` for `over-ceiling` and restore the same way.
- Her "NO RUNS YET" screen was a separate /top fetch that missed its 4.5s timeout (slow connection). It is not the cause. It also exposed two board bugs, both fixed:
  - **A failed load read as an empty board.** `lbTop` now tries twice (4.5s, then 8s) and keeps the last good board on the device (`wh_last_top`). On a failure the card shows that board ("Couldn't refresh — showing the last board loaded"), or "COULDN'T LOAD THE BOARD", never "NO RUNS YET".
  - **YOUR RANK ignored its `hidden`.** `#lbYou { display: flex }` beats the attribute, so a failed load kept the previous load's rank on screen. Fixed with `#lbYou[hidden], #lbEmpty[hidden] { display: none }`.

### 2026-10-06 — title loads a second sooner (launch day)

- `title-portrait-skyline.webp` (the towers card) is now q94 with its alpha kept exact, instead of lossless: 1.38 MB to 384 KB. It was over a third of everything loaded before the title paints.
- Measured composited over the plate it sits on: mean 1.5/255 off, p99 9, alpha identical. Full-screen title screenshot: mean 0.69 off.
- Fast 4G, phone viewport: the title paints at 2.9s instead of 3.9s, with 2.55 MB loaded before it instead of 3.57 MB.
- The four cutters that write this file now save it the same way (`cut_title_clouds.py`, `seal_skyline.py`, `cut_title_prompt.py`, `cut_title_options_out.py`).
- ⚠️ Moving the game to a custom domain needs `ALLOWED_ORIGINS` in `cloudflare/leaderboard-worker.js` updated and that worker redeployed FIRST. Otherwise every score submit from the new address is rejected 403.

### 2026-10-06 — search and AI-search basics

- `index.html`:
  - The tab title is now "Will Hill: Player One — Free Atlanta Runner Game".
  - Adds a canonical URL, robots, `og:site_name`, `og:locale`, image alt text, and JSON-LD `VideoGame` data (free, browser, five stages, music by Will Hill, Rare Agency).
  - Adds a `<noscript>` block with the same facts as readable text. The board is a canvas, so crawlers that don't run JavaScript otherwise see nothing.
- `public/sitemap.xml` and `public/llms.txt`.
- ⚠️ No `robots.txt`. Crawlers only read one at the domain root (`prodbykctw-max.github.io/robots.txt`), which this repo does not own. A missing one already means "allow all".
- Second pass, after measuring what Google actually renders:
  - The rendered page had ZERO words, because Google runs JavaScript and `<noscript>` is not part of that render. The facts now live as fallback text inside `<canvas>`. That text is in the DOM, is never drawn, and is deliberately text only: a link in there would take keyboard focus off the game.
  - The description and JSON-LD now say "Atlanta rapper", list all five stops (it said four), and tie the game to his official profiles via `sameAs` (realwillhill.com, @realwillhill on Instagram, X, YouTube and Facebook). A bare "Will Hill game" search is all the NFL safety.
  - `README.md` corrected. Search engines were quoting it verbatim (the public repo outranks the game for its own name) as "four neighborhoods" and "Cloudflare KV".
- Keep the JSON-LD, canvas text and llms.txt true to the game when stages or credits change.

### 2026-10-02 — intro replays once for everyone; credits are RARƎ AGENCY only

- Intro latch bumped to `wh_intro_v7`, so every player sees the intro (with
  the manholes card's wait) once more.
- The credits roll's SFX → prodbyKCTW line is removed. Client: "remove the
  credit for SFX under credits... just Rare Agency." The only credit is
  GAME DEVELOPMENT → RARƎ AGENCY (`src/render/credits.js`).

### 2026-10-01 — the manholes card waits for "… pause"

- Will Hill's request: his "pause" ad-lib after "jump over the manholes" was
  cut off. The take is re-encoded from his WAV (2.80s → 3.08s, the other 26
  untouched — `tools/encode_voice.py --only instructions/manholes`), card 3
  reads "Press JUMP to get over manholes… PAUSE", and that card cannot be
  tapped past until the take has finished; every other card still can.
  Intro latch `wh_intro_v6`. `tools/harness/voice.mjs`.

### 2026-09-29 — Will Hill's voice and music; the ending matched to him; coloured knockdown buttons

- **Voice lines** in every moment his folders name, random without repeats
  (details: GDD "Will Hill's voice and music"). `tools/harness/voice.mjs`.
- **Music** replaced with his four instrumentals, placed by the client on the
  Player One Soundtrack listening page (a private claude.ai page with every
  song and line, where the picks were saved). At his own levels until the
  client has listened — the level pass is still to come.
- **Ending:** his skin tone measured against the real Will Hill (his studio
  portrait, skin vs his white T-shirt, 0.315 in linear light) and applied
  against the painted white T-shirt; the stat board's labels now start under
  the W of SHOWTIME with the wall behind it (the PLAYER ONE sign) blacked out.
- **GAME KNOCKED:** GET BACK UP green, END RUN red.
- Latch → `wh_intro_v5` so everyone hears the voiced intro once.

**Open from this pass:** the music level adjustment, after the client listens.

### 2026-09-24 — HOW TO PLAY becomes Will Hill's intro bubbles in stage one

Merged (PR #18, `3dec992`) and deployed (`gh-pages` `3b2932b`). Will Hill's
management asked for the game to teach itself Pokémon-style — *"a text bubble
come from Will describing the same instructions"* — and the client approved it
for launch: *"no one else has played this. The competition hasn't start yet...
this is gonna be everyone's first time seeing this."*

- START → contest form (unless registered) → the run. No HOW TO PLAY stop.
  OPTIONS → HOW TO PLAY remains as a recap.
- Stage one, first time only: Will lands, stands still, the world freezes, and
  the player taps through eight cards ("Yo! It's Will Hill. / Help me make it
  to my show.", move, "Press JUMP to get over manholes.", dash, the bag,
  enemies, "Champagne Power Ups! / Invincible & [bag]x2 - 9 sec", "Let's get
  it!"), with the bag,
  bottle and a HUD-style enemy portrait inside the bubble on their lines.
- Latch `wh_intro_v5` — everyone sees it once, including anyone who saw the
  old screen (*"New intro."*), the voiceless cards (`wh_intro_v4`), the blue-arrow eight cards (`wh_intro_v3`), the
  ten-card script (`wh_intro_v2`), or the first
  script (`wh_intro_seen`, retired: *"clear everything out so everybody who has the game will see the new intro now"*).
- Full detail, decisions and the client's words: `docs/HANDOFF.md`
  2026-09-24. Tests: `tools/harness/tutorial.mjs`; harnesses that enter stage
  one cold seed the latch (`docs/TESTING.md`).

**Open, and the client's to decide:**

- **The bubble's final art.** Live now is a stand-in pixel speech bubble in
  the look of Dan the Man's (his reference), drawn in this game's own pixels.
  Options offered: his artist draws one; a still from the Dan the Man video
  matched exactly; generated options to pick from.

Not happening: commentary over each instruction. Client, after playing the
live build: *"No commentary for each instruction... what you just showed me on that link is what we have."*


### 2026-09-10 — dashboard rebuilt, credits fixed, full load/security test, merged and deployed

The closing round for this build. Client: *"I turned in everything I needed
on this game... wrap up all the documentation and update everything, push
everything, deploy everything."* All of it is merged to `main` (`e1711ca`)
and live — verified directly, not assumed, on both the game and the
dashboard.

**Dashboard rebuilt as a Salesforce Lightning console** (`cloudflare/dashboard-worker.js`)
per Kema's ask — she's a Salesforce admin and wanted the admin tool to read
like one. Dark navy global header, left app-nav rail, white cards, blue KPI
tiles that are now real navigation (click Entrants/Kills/etc. and it jumps
to that section), sortable list-view tables, a **Top 3** leaderboard card
promoted above the fold on Home (the client's own priority: *"the top
three... should be like one of the main things that they see"*), the old
Runs-last-72-hours sparkline demoted below it. Only the front end changed —
every route and D1 query is byte-identical to before. The hand-painted
world map is gone, replaced by a plain sortable Locations table (a real
Lightning report is a table, not a canvas); `worldmap.js`/`mapdata.js` are
unused but not deleted. Real charts now: a part-to-whole stacked bar for
Cause of Death using a colorblind-validated palette (the old blue/orange/red
combo genuinely failed a CVD check — orange vs. red measured ΔE 2.5, well
under the safety floor), and a line+area sparkline with a nearest-point
crosshair tooltip. Funnel bars show percentage of Started. Pinch-to-zoom is
blocked on the whole dashboard (the same gesture-blocking technique the
game's `index.html` already used, since `user-scalable=no` alone does
nothing on iOS Safari). "Bottles Thrown" renamed to "Bottles" — the
champagne bottle is a pickup, not a thrown projectile. Two of the old
dashboard's harnesses (`dashfit.mjs`, `dashglow.mjs`) tested failure modes
specific to the painted-plate design that can't happen anymore and were
retired with a note explaining why; `dashload.mjs` was updated and caught
two real bugs in the rebuild (an unreachable mobile nav rail, and a full
table rebuild on every 5-second poll with no memoization) before either
shipped. Full detail: `docs/HANDOFF.md`'s two entries from today.

**Credits screen: no separate DESIGN line.** Client: game development
already covers design, so the `_kematry` DESIGN row is gone; MUSIC and
SOUND EFFECTS merged into one MUSIC/SFX line (`src/render/credits.js`) —
same person, same credit, no reason to say it twice. ⚠️ Superseded
2026-09-29: the line is now **SFX** only — the music is Will Hill's
instrumentals, and the client: *"change the credit for me to only SFX...
I didn't produce any of the music."*

**A full load and security test against the live account**, client:
*"pressure test... 10,000 people try to download, play, visit this
site... let's see if bots try."* Every one of the leaderboard worker's
abuse defenses (origin lock, both honeypots, the score ceiling, the rate
bound, oversized-body/malformed-JSON/bad-phone/bad-run-id/bad-events
rejection) tried directly and confirmed working; a 100-way simultaneous
race from one identity confirmed the D1 "keep the highest" upsert drops
nothing; a 30-way simultaneous replay of one run id confirmed exactly one
accepted and the rest refused; 10,000 distinct submissions at concurrency
200 — all 10,000 accepted, zero errors, the public `/top` endpoint held a
98% edge-cache hit rate across 37,088 reads during the flood. The contest
switch had to be opened to run any of this (the worker gates `/submit` on
it before anything else) and was closed again the instant testing
finished; push notifications were toggled and returned to their starting
state the same way. Every row the test created was deleted afterward and
independently verified against the database (not the test script's own
report) — zero entrants, zero rejects, the D1 file back to its exact
pre-test byte size. Full numbers and methodology: the client has the
"Load & Security Test Results" document (same two formats as the ops
reference). Not repeated here in full — see that document instead of
re-deriving these numbers from a different source.

### "Loading issues" — the deploys themselves were breaking live players

Client, from a live phone share: *"We're having loading issues with the game."*
Root-caused with live-host probes, gh-pages history, a route-intercept
experiment on the production build, and a file:line audit of the whole boot
path. Three confirmed causes; the loader-fragility one (`images.js`,
no-retry `Promise.all`) is another session's lane and is not touched here.

**1. Every deploy stranded live players.** gh-pages is force-pushed as a fresh
orphan, deleting every previously published hashed file — while `index.html`
is served `cache-control: max-age=600` (the page's `<meta>` no-cache tags are
inert; the comment claiming otherwise was false) and an installed PWA can hold
it far longer. **Seven deploys on 2026-08-18** made seven windows in which a
real phone held an index whose bundle 404s: the module never runs, and the
error screen lives inside the module that failed — black screen, no message.
Measured: one 404'd boot asset → canvas 0.3% lit (dead) or stuck at the
loading card forever, vs 79.9% healthy.

**Fixed by publishing the UNION** (`tools/deploy_union.py`, called from
`deploy.sh`): recent generations' `assets/` files are carried beside the new
build (hashed names cannot collide), aged out by `asset-ledger.json` after
`RETAIN_DAYS` (14). The first union deploy also mined today's six deleted
trees out of the reflog, **un-bricking everyone stranded today**. Proof: the
13:31 deploy's stale `index.html` served over the union tree boots to a
79.9%-lit title with zero 4xx — identical to healthy.

**2. `title.mp3` raced the boot download.** `music.play()` ran from the first
frame of the LOADING screen (the cue map sends `'loading'` to the title cue),
fetching 461 KB against the title art, even with MUSIC off. The loading
early-return now sits above it; verified on a throttled connection: zero
`.mp3` requests until `screen === 'title'`. All audio harnesses green
(`musicbox` 20, `endcue` 11, `loopseam` 9, `graphwire`, `pausemenu` 13).
`musiccheck`'s "4 MISMATCHED" durations were cue-sheet bookkeeping drift —
the client re-cut four cues on 2026-08-16 and the harness table still held
the 08-13 numbers. Fixed in `0fab986`: `cue_sheet.json` now carries a `dur`
per cue measured from the shipped files and the harness reads it; all ten
match.

**3. A boot audit found one black-screen landmine**: `audio.js`'s `ensure()`
built the audio graph OUTSIDE its try, synchronously at import — a Safari
denied-audio throw would have aborted the whole bundle. The try now covers the
graph. Two adjacent findings (the error screen survives <1 frame before the
LOADING card repaints over it; no timeout on the boot chain) are **handed to
the loader session via MERGE_STATE**, not fixed here — they live in the exact
`main.js` region that session is editing.

Checked and eliminated, so nobody re-chases: no tod double-download, no
boot-time leaderboard call, no fonts/analytics/service worker, corrupt
localStorage cannot brick boot, and re-encoding the art is off the table
(WebP q85 visibly damages the dither — measured).


### Buckhead's difficulty — corrected to a half-step, not a level swap

Client, discussing before acting: first said "Buckhead reduced by 50%, not
L5P" (confirming stage 4 stays untouched), then corrected the SHAPE of the
50% once he saw the first proposal: *"Buckhead should still be harder than
the previous stage... evenly, balanced, progressive... reducing that by
50%, no other stage should be adjusted."*

**What shipped first and got reverted:** Buckhead's recipe set to
Underground's (stage 3) numbers exactly — a literal reading of "cut the
climb above baseline in half" that happened to land precisely on an
existing stage. Mathematically clean, but wrong shape: it made stage 5
*easier* than stage 4, a step BACKWARD in the run rather than a gentler
step forward.

**What actually shipped:** Buckhead = L5P + HALF of the fixed per-stage
step every earlier stage took (+0.018/+0.02/+0.036/+0.05/+0.054 was the
full step; Buckhead gets half of each). Still strictly harder than L5P —
the climb keeps going — just at half the rate, so it reads as an eased
finale rather than a fifth full escalation. `gapMax` holds at L5P's own 4
rather than halving to a meaningless fraction. Stages 1-4 untouched, per
his word. Measured result: 35 enemies placed vs. L5P's 33 (was 37 under
the old full-step recipe) — a small, deliberate bump, not a spike.

`bags: 25` is untouched (separate, already-derived score-ceiling decision)
but `enemy` density DOES feed that ceiling through the real generated
levels, so `ceiling.mjs` was re-run rather than assumed safe: perfect run
holds at **66,900** (coincidence of the arithmetic — stomps -100, doubled
bags +100), flawless-no-bottle **49,500** (was 49,600), both invariants
intact with room to spare. The derivation comment and table in
`leaderboard.js` were stale from an even older 4-stage/61,650 era and are
now corrected to match (140 enemies, 174 doubled bags, 66,900 total).

Full sweep re-run and green: ceiling 17 ×3, finishrun 15, relay, stageflag
8, cloudseal 15, endcue 13, relayboard 10, skyleak 5, pitsky 10, deferboot
12 ×3 (needed the preview server up), stagesweep (strip generator, no
assertions). `relaytod`'s "PRESS START is" flake was investigated by A/B
against the pre-change tree — it fails at a similar rate either side (a
fixed 1700ms wait in the harness, not a regression) and was left alone.

### Can't submit without agreeing to the Privacy Policy — and a real latent bug found on the way

Client: "add a checkbox next to privacy policy. Can't submit without
agreeing to privacy policy." Built as a real `<input type="checkbox">`
(`#fAgree`), last check in `save()`'s validation order — content errors
(name/phone/email) still surface first, the consent gate last — so SAVE
refuses and focuses the box with "Check the box to agree to the Privacy
Policy first." if it's unticked. The words "Privacy Policy" inside the
label are their own `<button>` (`#btnPrivacyInline`) that opens the same
`#privacyLayer` popup the bottom link does — nested INTERACTIVE elements
inside a `<label>` don't forward their click to the labelled control (only
plain label text does), so tapping the words opens the policy without
also silently checking the box; wired with a real, non-`on()`-helper click
listener (`preventDefault`+`stopPropagation`) since `on()` never hands its
callback the event object anyway. New harness `agreegate.mjs` (11 ×3
green) proves this with a REAL `p.click()` at real coordinates, not a
synthetic dispatch — the only thing that can catch a label routing a click
to the wrong control.

**Two real bugs fell out of building this, both fixed:**
1. `fillForm()` — which clears `.bad` field flags, repopulates a returning
   registrant's name/phone/email, and now unchecks the agreement box —
   had been **dead code since some earlier round**: its call sat past an
   early `return` in `show()` that fires whenever the form overlay opens,
   so it could never run. Silent because a first-ever open of a blank form
   looks identical whether or not it ran; found because THIS feature
   needed the box to reset on every open and it wasn't. Moved the call
   above the return; the second, now-doubly-dead call site removed.
2. The `:checked` checkmark's gold fill — `background: linear-gradient(...)`
   followed by `background-image: url(svg)` in the same rule doesn't
   layer the two; the longhand replaces the shorthand's image and the
   shorthand's own reset drops `background-color` to transparent in the
   same breath. `.checked` read `true` in the DOM the whole time; only a
   zoomed screenshot showed the box painting no gold behind the check
   mark. Split into explicit `background-color` + `background-image`
   longhands; `agreegate.mjs` now reads the COMPUTED background back
   rather than trusting `.checked` alone, so this class of bug can't
   regress silently again.

Regression: entryfit 72 ×3, hapticbtn 26 (its own four-inputs count moved
to five — fAgree is a real fifth field now), entrypaths 9 (checks the box
before SAVE), outbox 20, relayboard 10, share 12, statsync 7, finishrun 15,
betweenscreens 22, optionsmenu 31, panelnav 16, startflow 23 — all green.

**Parked, per the client's own words ("let's discuss these before we
act"):** whether the current Privacy Policy popup is legally sufficient as
a combined privacy + contest terms-and-conditions acknowledgement for a
real-prize contest — it is privacy-only today (what's collected, on-device
storage, no selling, removal contact); a binding contest T&C typically
also needs eligibility (age/geography), no-purchase-necessary language,
prize description, winner selection/notification method, a liability/
publicity release, and governing law — none of which this session should
invent unconfirmed. Also parked: the stage-5 difficulty rebalance ("Buckhead
no harder than L5P, reduced ~50%, even progressive ramp across all five") —
measured and proposed, not yet touched in `stages.js`, awaiting the
client's confirmation on the exact target.

### The finish line banks, and the form's third link is the PRIVACY POLICY

Two client decisions in one round, discussed before building ("let's
discuss these before we act"), then confirmed:

1. **Banking.** "Banking at each finish line, robbery only risks the
   current stage's pocket." `state.banked` locks in at every stage clear;
   the knockdown scatters `score - banked` only. NO worker change — both
   sides compute from the same event log and a capped knockdown just emits
   fewer `bagLost` events. New harness `bankline.mjs` (4 ×3 green): banks
   at the line, floors at the bank, log counts the pocket exactly, control
   stage still loses everything. GDD has the rule ("The finish line is the
   bank"). One honest subtlety on the record: a scattered bag can be caught
   in the same tick as the hit (Sonic-style, deterministic +100) — the
   harness tolerates one bag, the log stays exact.
2. **Privacy policy replaces CONTEST INFO.** Same #btnFormInfo id,
   relabelled PRIVACY POLICY; opens its own card (z 32 over the form's 31)
   in the house navy/gold: what we collect (name public / phone+email
   private, winner contact only / run stats), on-device storage, no
   ads/trackers/sales, removal via therareagency@gmail.com, plus his
   one-line contest-rules pointer as a footnote. BACK closes the layer with
   the form intact underneath. entryfit 72 ×3, hapticbtn 26 ×3 — the
   latter needed its own fix: its btnFormInfo click-count check was written
   against an unwired stub and left the now-real popup covering every later
   probe (three pills "failed" at once; pinned by A/B stash test).

### ✅ THE TEST SCORES ARE WIPED — the contest database is clean (2026-09-02)

Client, closing the parked decision: "wipe the test scores from the
database." Done against the live D1 and verified: `runs` 0 (live /top
answers an empty board), `run_stats` 0 (dashboard starts from zero).
KEPT on purpose: the 6 `seen_runs` replay locks — a device still holding a
saved test log gets `replay`-refused instead of resurrecting a test score —
and the tester's registration (a sign-up, not a score; he is never re-asked).
His DEVICE still shows 26,700 locally until its site data clears; that
surface cannot reach the board. ⚠️ Do not "restore" MikeJone anywhere —
this wipe was the client's explicit instruction.

### The MikeJone scoring investigation — three numbers, one run history, one real bug

Client, with two phone screenshots: board said 13,350, the share card said
26,700, and his stage-5 run ended at $950 — "we need to troubleshoot the
scoring system."

**Resolved against the LIVE database, not theory** (D1 read-only query):
`runs` holds MikeJone at **26,700**, written 2026-09-01 04:59 UTC, and
`run_stats` shows FOUR rows all within 330ms — the outbox backlog flushing
in one burst the moment the TITLE/HOME chat's verdict fix reached his PWA.
His board screenshot predates the flush (13,350 was his best-then); the
share screenshot postdates it (26,700, his real best run: 289s, stage 4,
7 bottles). The $950 stage-5 run was a dev-door run — no best_stage-5 row
exists in the DB, so the submit gate held exactly as designed, and the
robbery math (bagLost −100, one event per bag, both sides of the wire) is
sound. /top now serves 26,700; his board shows it on next open. THE
SCORING SYSTEM WAS WORKING.

**The one real find:** `bankLocalRun` was UNCONDITIONAL on both exits while
`lbSubmit` was gated — so a `?relay=1` walk (permanent aura, every bag
doubled) banked an unbeatable ghost onto "your best on this device" and the
share card could brag a number the contest never saw. Both bank calls now
take the submit's own gate (`!isRelay() && startStageIndex() === 0`);
relayboard.mjs grew five banking checks (10 ×3 green — door runs leave no
trace local OR remote, real runs still bank). Also caught in the walk:
`gamesCompleted` still said `bestStage >= 4` from the four-stage era — now
5.

### STAGE 5: BUCKHEAD THEATRE — the finale, cut, wired, sealed, and shipped

Client, with a geometry-matched 1536x1024 night/day pair: *"5th and final
stage."* The Buckhead Theatre — marquee lit, twin red banners, Gallery 3180 /
Roswell Road / Henry's Bakery / Cocina 307 flanking — is stage 5, after L5P,
with the ending scene following its finish line (nextStage() is
STAGES.length-driven, so the handoff moved by itself).

**The build, end to end in one session:**
- **Art:** full SAM cascade run IN THIS CONTAINER (torch CPU + vit_b
  checkpoint installed fresh) — 349/446 masks per half, grouped to 8 cards
  each (theatre, left/right blocks, banners, marquee, trees ×4-window sway,
  planters, lamps), recompose diff 0.003%/0.000%. Ground line measured at the
  kerb, y≈788 both halves → groundFrac 0.770, meters 9.0. Lettering rides
  BASE_DEPTH; depth lives in planters/lamps — until cut_audit flagged the
  planters RULER CUT (mask runs into the crop's bottom edge) and they went to
  0.50: planted things take the ground's depth.
- **Day weather:** scrub lifted one puff, spread placed 19 copies (61%
  column cover), and the skystruct seal fought three rounds: the size-floored
  "cloudish" exclusion dropped 31,755px of sunlit glass-tower structure from
  the seal. Diagnosed by rendering structure-minus-seal (30,742 red px → the
  mullion lattice) and by TERM (hue rejected 0; the size floor rejected all
  of it). Fix: the skill's ring test made executable — `cloud_ring_min` in
  scrub_stage_clouds.py (a cloud floats in sky-ring; a facade sits in
  structure) plus `blue_gap_r` at least as strict as cloudseal's own air
  test. 556 unsealed px remain; **cloudseal 15/15 ×3**. Skill updated in the
  same commit.
- **Wiring:** stages.js entry (sky sampled off the plates: near-black night,
  #4696d1 day; separation 4 — a street made of words), music as a REPRISE
  (stage_05/map_04_05 alias stage_01/map_01_02's files, zero new bytes — a
  real Buckhead cue drops into the slot whenever the client cuts one),
  martamap grew the RED LINE NORTH (civic/northave/artscenter/lindbergh/
  buckhead at ring-measured coords) with a Five Points transfer junction in
  route() — the ride runs Inman Park → Five Points → north, on the rails.
- **The score ceiling, re-derived by measurement** (ceiling.mjs): finale
  quota 25 bags — NOT the ramp's 117 — because three ceilings bind: the
  deployed worker's MAX_LEGIT_SCORE 70000 (new perfect run measures 66,900,
  NO live worker change needed), bags alone < 50,000 (42,500), and flawless
  no-bottle < 50,000 (49,600 — a first guess of 30 bags hit 50,100 and broke
  "the doubler is what closes the gap", which ceiling.mjs now grades
  directly). BAGS_IN_GAME 425, PERFECT_RUN 66900.
- **Verification:** ceiling all-green, cloudseal 15×3, relay, relaytod 27,
  stageflag 8 (+?stage=5 door), relayboard 5 (last-stage submit gate moved to
  index 4), endcue 13 (map_04_05 → credits chain), finishrun 15, deferboot 12
  (new slots warm), daylamps 15, pitsky 10, skyleak 5, loopseam 9, musiccheck,
  daynight (buckhead: ZERO hard columns/flat rows at every position — the
  cleanest cut of the five). The 4→5 sweep also touched ten harnesses, seven
  tool registries, GDD/README/manifest/TESTING prose.
- **Deliberately NOT done here:** the dashboard's painted 4-row stage funnel
  (his artwork holds four rows; a fifth sits on the border — DASHBOARD chat's
  call), and any Cloudflare change (none needed — the point of the 25-bag
  quota).

### The sign-up is the Jandé card, in the game's colors — and the painted cabinet left the build

Client, correcting the round below: *"not the leaderboard but the
registration form. Revert the leaderboard. But the registration form should
be the color scheme of the game."* Two references on record: his Jandé
registry screenshot (the LAYOUT — centred rounded card, letterspaced kicker,
big heading, stacked fields, ONE glossy gold button, underlined skip link)
and his crop of the old form (the COLORS — deep navy, gold #f0b429 heading,
red "required", cream text).

The form is real DOM now: navy gradient card with a thin gold border,
"WILL HILL · PLAYER ONE" kicker over a gold ENTER THE CONTEST heading, three
labelled fields (white caps + red required + dim private/public note), a
gold-gradient SAVE & ENTER with a bevel ledge, an italic underlined "play
without entering" (btnSkip, same notNow), CONTEST INFO as a dim gold link.
The ✕ stays dead (`display:none`, id kept for wiring) per "exes don't need
to be back buttons." Everything load-bearing survived untouched: scrim eats
taps, honeypot, validation, keyboard lift (now 22vh under 640px tall —
17vh left SAVE 17px under the small-phone keyboard, measured), haptic
switches, all button ids.

**contest-entry.webp and glow-entry.webp are OUT of the build** — imports
removed from panel.js, ~134 KB off the boot, dist verified clean. The title
lockup still hangs above the card but only on 'post'/'menu' journeys: on
'start'/'title' the real title screen shows its own full-width lockup
through the scrim right there, and a second small copy read as a misprint
(panel.js stamps `data-flow` on the layer; also hidden ≤640px tall, where
the centred card leaves less band than the lockup is tall — it was poking
13px off-screen). Found en route: `overflow` on the card clips the
`bottom:100%` lockup to nothing — the scroll lives on #pvForm instead.

Harnesses: **entryfit rewritten** for the DOM card (72 checks ×3 green —
fit/taps/palette/lift/logo-gating/error/no-plate-fetches), btnglow's entry
section regraded to the no-bloom contract with the pulse checks moved to
the settings cabinet (25 ×3), hapticbtn drops the dead ✕ (26 ×3),
entrypaths 9, startflow 23, panelnav 16, titlehome 176, betweenscreens 22,
optionsmenu 31, outbox 13, relayboard 5.

### The five-part post-game round — board, form logo, ending pace, knocked card

Five client requests, built in one round (three by subagents, verified by
their own harness runs, integrated here):

1. **~~The board is the Jandé registry~~ — REVERSED, the Jandé look was for
   the FORM.** The round below built the board as the Jandé registry card off
   "The leaderboard needs to be like the Jandé registration board. No MARTA
   frame. Client scrapped." His next message corrected the target: *"So
   sorry, not the leaderboard but the registration form. Revert the
   leaderboard."* The board is **fully reverted to the MARTA ticket**
   (`f088378`, spliced back from `05b3065`: leaderboard-card.webp bg,
   ROW_TOP fractions, five cqw rows, absolute #lbActions) and the Jandé
   layout went to the CONTEST REGISTRATION FORM instead — see "The sign-up
   is the Jandé card" below. Post-revert board suite green: optionsmenu
   31×3, pausemenu 13, btnglow, ceiling 15, share 12, panelnav 16.

2. **The title lockup sits above the contest form.** "Logo from title
   screen should be neatly fit at the top of form" — the three SAM-cut
   lockup cards (wordmark, PLAYER ONE, stars) composited via one crop
   window, hung off the card's top edge in the scrim band, zero added bytes
   (same hashed files the title ships). Hidden in short-landscape and
   faded during the keyboard lift. entryfit grew 9 checks: 53/53 ×3.

3. **The ending holds the stats longer.** RESULTS_AFTER 140 → 320 (~5.3s)
   before the board arrives over his painting; a tap still brings it sooner.

4. **The knocked score is big.** GAME KNOCKED's dollar line 18 → 40 in both
   variants; the stacked-line renderer spaces by size, so the card reflows.

5. **The knocked card's buttons are MAIN MENU + ENTER THE CONTEST** (no
   continue left; GET BACK UP with a continue is untouched). Submission is
   unaffected — the death path submits before the card draws.
   betweenscreens regraded (22 ×3); optionsmenu's death-path check now
   presses the CONTEST button by label, not [0].

### The pads moved on his thumbs' orders, and every button buzzes now

**Placement, round two** (client, from play): arrows lifted 34→48px and the
deliberate 4px ◀▶ seam opened to 14 ("left arrow a little more to the
left, away from the right arrow" — input.js's 26px slop still owns all of
it); JUMP up 18→34 and stepped in 16px from the edge; DASH exactly where it
was ("the dash remains where it is" — the two circles clear by geometry:
centres 75px apart vs 73px combined radius). Landscape rides along at half
lift. `padlift.mjs` rewritten to grade the new numbers, 13 checks.

**Haptics: "every button should have haptic feedback."** Two finds:
1. The contest form's four buttons (SAVE, NOT NOW, ✕, info) lost their iOS
   switches when the form became its own screen — `attachAll` only covered
   `#panel`, and `hapticbtn.mjs` had been failing on exactly those four ids
   ON MAIN. One more `attachAll($('entryLayer'))`; attach() is idempotent.
2. The CANVAS buttons (PRESS START, the banner, OPTIONS, MUSIC, the pause
   control, every between-screen and pause-menu button) never had haptics at
   all — no element under the thumb. main.js now builds invisible overlay
   hosts carrying switches, synced to the live rects 5×/sec, forwarding
   each tap as a synthetic pointerdown into the canvas's own handler —
   synchronously, so the MUSIC unlock still counts as the gesture. Gated on
   `haptics.wantsSwitches()` (attach()'s own precondition — NOT
   isSwitchRoute, which desktop Chromium fails by having vibrate(), which
   is why the layer was invisible to ?haptest=1 until the gate was split).
   Off iOS none of it exists, so no desktop harness sees an overlay.
`hapticbtn.mjs` now 27 checks: the four form ids restored, the four canvas
hosts present/sized/switched, and a tap on the PRESS START host still runs
the start chain.

### The spare portrait left the boot — 541 KB lighter, invisible

Client, on the intro layers: *"we killed the transition of those... how can
we lighten this up?"* The re-encode suite's free lane, shipped:
`title-portrait.webp` had two jobs left — the dim loading backdrop and the
7px eye-pupil source — and both source from `title_noopts` (the plate the
player actually sees) now. Measured before cutting: the two files' eye
patches differ ≤24 levels on pupils drawn at half scale. The import itself
had to go (an asset import ships the file even unused); the `title_base`
key fallbacks stay so its absence can never throw. Title wait: 3.78 →
3.25 MB. Eyes verified tracking after (10% gaze-region change between
cursor extremes). NOT cut, deliberately: the sign/hero/pole card files
(~121 KB) still drive the settled screen's sway — the signs breathe;
killing them buys pocket change and a static painting. The sign FLY-IN
question is settled separately: it died 08-14 in `5aca0cd` as a side effect
of background-first (the bare plate carries the furniture painted, flying
cards would double-print), the client says painting-first was all he
wanted, and the fly-in stays gone. Suite green: titleshells 15, titlefit
48, titlehome 176, titleintro 12, barescars 8, introorder 4, deferboot 12.

### Dash is safe passage, the dev doors are off the prize board, and links unfurl

Three from one review round of an outside patch spec (client-supplied,
reverse-engineered from the minified bundle — several of its claims were
stale; these were the real ones, two of them reshaped by the client's own
word):

**Dash passes through enemies.** Client, overruling the spec's dash-kill
proposal: *"as long as dashing doesn't hurt me, I will keep dashing — just
being able to dash past enemies, instead of having to kill them."* Audited
first: there were NEVER dash i-frames — the contact branch ignored
`dashing` entirely, which is why dashing into an enemy always cost a heart.
One check in `enemy.js resolveEnemyCollision`, after the stomp box (a
dashing descent that reads as a stomp is still a stomp), before the damage
roll. The enemy lives; no score, no bounce, no air-jump refund — the stomp
keeps the kill as the higher-skill verb. `tools/harness/dashpass.mjs`
grades both sides (5 checks; its own first version called the working stomp
broken by sampling vy fifteen gravity ticks after the bounce — minimum-
tracking fixed the instrument, not the game).

**`?relay=1` and `?stage=N` runs no longer submit.** `lbSubmit` fired
unconditionally on completion, so a relay bag-farm (no enemies, no pit
deaths) would have landed on a board with a real prize on it. Gated in
`nextStage`: submit only when the run began at stage one with the full game
on; the doors stay fully playable and the local on-device bank stays
unconditional. `tools/harness/relayboard.mjs` (3 checks × 3 runs): relay
run → 0 submits, mid-game start → 0, plain run → exactly 1.

**Shared links unfurl now.** `index.html` had zero og:/twitter: tags — a
pasted link rendered blank in every messenger, in a share-driven contest.
Full card set added; the image is a 1200×630 band cut from the title
painting at `public/share-card.jpg` (un-hashed, stable URL — crawlers
cannot run JS). Copy avoids naming contest dates (still blocked on Will
Hill's team).

**And the PWA bottom band is instrumented, not guessed at a fourth time.**
The client's screenshot shows a 59pt black band below the painting and
clipped button feet — on a build whose CSS calc AND standalone stretch are
both live, so the box was measured before iOS settled its geometry.
resize() now re-runs on a short schedule (300ms/1.2s/3s) and after
orientationchange; and `?probe=1` (URL-only dev door) overlays every number
the sizing chain reads — innerHeight, visualViewport, CSS box, bitmap,
screen, env insets, standalone — so his next screenshot IS the diagnosis if
the re-measure alone doesn't close it.

### START is a button now — tap-anywhere is dead, at the client's reversal

Client, from his phone: *"I can still tap anywhere and start the game. I
thought we removed that."* What was removed back then was the black TAP
ANYWHERE card; press-anywhere-starts had deliberately outlived it ("PRESS
START means press anywhere," his instruction of that day). His new word
supersedes it: the run now starts ONLY from his painted PRESS START
lettering (`title.hitPrompt`, 24px slop — the most generous of the four
controls since the sky above it is free and OPTIONS/banner/dead-band are
hit-tested first). A tap on open art does nothing except the free audio
unlock. Keyboard Space/Enter is unchanged. The intro skip rides the same
target — a tap on the prompt's position mid-assembly still starts, open art
mid-assembly no longer does. Seven harnesses that tapped open art to start
runs were moved to the prompt in the same commit (startchain — which every
flow harness rides — plus direct taps in relaytod, titleintro, panelnav,
musiccheck, startflow, optionsmenu); `relaytod`'s "open space is START"
check is INVERTED to grade the new rule both ways.

**And the PWA bottom, measured, is fine**: `titleshells` now simulates the
home-indicator strip (`__safeBottomOverride: 34`) and the control block's
foot clears the usable screen by 8px on the PWA geometry — the earlier
homeLayout inset fix holds. 15 checks × 3 runs across five geometries.

### Safari and the PWA finally frame the same painting — the clouds show in both

Client, with a photo of each shell: *"we need to find some middle ground so
both of them... I've worked hard on them clouds bro and that's not showing
up on the web browser."* The installed app was already correct; Safari (and
every short browser viewport) cropped the title plate to the wordmark's
exact ink row — 0-1px of sky, photographing as a clipped title. The cause
was deliberate history: the fit's top margin was zeroed back when PRESS
START was PAINTED at a fixed source row and an iPhone SE landed the drawn
controls on his lettering. Both premises have since expired — the whole
control block is drawn from the screen's bottom inset now, and the client
overruled "sky is expendable." Fix in `stillscene.js` fit(): the top keeps
`min(leftover budget, 110 rows)` — leftover-funded, so when the crop needs
the whole budget nothing changes (the SE guarantee is intact by
construction) and the already-correct PWA is untouched. Measured after:
PWA 84px of sky (unchanged), Safari 39px, ~830-shells 56px, SE 21px, Pixel
54px — clouds in every shell, wordmark clear of the top in every shell.
New harness `tools/harness/titleshells.mjs` grades all five geometries from
pixels (10 checks × 3 runs); titlefit 48, titlehome 176, titleintro 12,
barescars 8, optionsmenu 31, entryfit 44 all green on top of it.

### The soundtrack is warm before its screen asks — and the worker stops burning its own cache

Client, at Little 5 Points with the music arriving late: *"music that I
worked hard to have come on immediately now is delaying... everything needs
to be ready on my game even if it cost me a little bit of load upfront."*
Two real causes, both fixed:

**1. Stage cues were NEVER prefetched.** Every cue element is built
`preload='none'` (deliberate — ten tracks must not race the boot), so a
cue's download started the moment its screen first asked. Only the MAP cue
got `warm()` (at 55% of a stage); the stage tracks fetched at stage entry,
late on any cold cache. Now `backgroundLoad()` warms the whole soundtrack
behind the art — stage one's cues the moment a run is possible, the other
seven staggered 900ms apart once the images are done (decodes never stack
past music.js's own 2-buffer cap). `warm()` grew one guard in the same
commit: never `el.load()` the cue that is playing — load() RESETS a media
element and would cut the soundtrack mid-note.

**2. The service worker burned its whole cache on every deploy.** The cache
NAME embedded the build id, and activate deletes every other-named cache —
so each of the 13 deploys across 08-18/19 threw away every unchanged plate
and song and re-fetched ~21 MB. That is why music that had been instant
went cold repeatedly. The cache is one stable name now (`wh-p1-static`);
the per-entry purge already evicts exactly the files a new build dropped,
which is the only eviction hashed names ever needed.

Graded: `deferboot.mjs` B4 (all ten cues warmed on dev, read from
`music.status().warmed`) and C3 (all ten fetched on the hashed prod build
with no gesture), ×3 runs; full music suite green (musicbox, loopseam,
endcue, musiccheck, graphwire, pausemenu).

### The title shows on its own art — the load went from one wait to none

Client, after watching a fresh visit take ~5 seconds to the title: *"I don't
wanna see loading. Period."* Second cut, same day as the deferral below: the
title no longer waits for ANY of the game behind it. Boot pass 1 (the title's
own ~3 MB) puts the full title screen up; REST (sprites, props, stage one,
the ending) loads while the player reads it, and the one canvas exit from
the title — `startRun()` — holds on the LOADING card in the rare case a tap
beats it, released by `update()` the moment the art lands. Audited first: on
canvas the title reads only its own keys; the contest form, OPTIONS and HOW
TO PLAY are DOM and fetch their own files. If the run hold's loader FAILS
three consecutive flights, it escalates to the `bootError` card (RETRY,
cache-busted) — the standing rule that no failure may present as eternal
LOADING now covers the hold itself. `booterror.mjs` was updated in the same
commit: a dead sprite no longer kills the boot (the title coming up is now a
graded improvement), and the red card is graded where it now appears — after
START. Why the game "never loaded like that before": the wait was always
there but INVISIBLE — `de5c3f2` (08-15) started the loop before the load, so
the LOADING card was seen for the first time; before that the same seconds
were a black page. Then 08-18's ten deploys re-hashed 3.86 MB of assets and
invalidated phones' caches over and over (docs/LESSONS.md #25). The game
never got heavier: 20.69 MB imported at the first commit, 21.58 MB now.

### First-load deferral — the boot buys the title and stage one

Client: *"My goal is to have an instant load every visit."* The first-visit
half (the worker cannot help a first-ever visit): the boot manifest now
carries the title, sprites, props, ending art and **stage one only**; stages
2-4 and the MARTA map (~2.2 MB of the 9.6 MB boot) fetch behind the title
via `loadLate()` — idempotent, self-retrying (3s cooldown), and guarded so a
time-of-day swap mid-flight discards the stale half instead of landing it.
The `?stage=` dev flag's target rides along in the boot set, so the flag
still works. The safety is the **platform hold**: update()'s `riding` branch
gates `startStage` on `stageArtReady()` + the map, pinning the ride at full
progress and keeping the retry warm rather than entering a stage backdrop.js
would draw bare. `__startStage` is deferral-aware for the harnesses. The
repeat-visit half is the service worker already live: it caches the
background fetches as they land, so visit two serves everything from cache.
Graded by `tools/harness/deferboot.mjs` — 9 checks × 3 runs: title boots
with stage-2 art unreachable, ride holds then releases on unblock, and
boot-before-late request order proven on dev AND the hashed prod build.

### The L5P seam was two corrupt pixels, not a repeat problem

Client, long ago: *"that should be the first seam of the bg where it repeats."*
`seamsweep` has carried it as the worst number in the suite ever since — L5P's
plate join at a **194.1 step, 7.29x that frame's own p99, on 26 of 100 frames.**

It was never a repeat problem. `l5p-base` opened with two columns at luma
**251.6 and 142.4** in front of a plate whose next column is 5.0 — a white line
down every row, printed again at every plate width. `edgewood-base` had one at
its right edge. A resampling artifact at the frame border, and
`tools/fix_seam.py` was written for exactly it, documents it in its own header,
and **had never been run on these two plates.**

`--repair` clamps the first good column outward — no crop, so plate width and
every `span` / `xRanges` / `light.x` fraction stays valid.

| | before | after |
|---|---|---|
| `l5p-base` seam ratio | 37.2 | **0.6** |
| `edgewood-base` seam ratio | 9.8 | **0.5** |
| `seamsweep` L5P worst join step | 194.1 | **6.0** |
| `seamsweep` L5P median join | 190.8 | **3.7** |
| `seamsweep` edgewood worst join | 26.2 | **9.8** |
| worst edge anywhere in the sweep | 194.1 | **29.9** |

Every stage's join now sits below its own frame's p99 — quieter than the
painted detail around it. Underground's own join (13.6) was never the target
and did not move.

### The Underground doubling — one number that was never wired up

Client, with four phone captures: *"It's always underground with double shit in
there in the background double pose double building and all the issues day and
night."* Then: *"Buildings and buildings clouds and buildings we gotta fix this
man. We are almost done with the game."*

Three complaints, one cause. `src/render/backdrop.js` has read
`bg.separation` per stage since `ca206e4`, defaulting to 16px, and the comment
in that same commit says *"Underground takes 4"* — **and no stage ever declared
it.** `git log -S separation -- src/world/stages.js` returned nothing, ever. The
stage of signs ran at the 16px cap its whole life.

Measured off the live game at 82% of the stage, before → after:

| card | before | after | what it is on screen |
|---|---|---|---|
| `towers` | −15.3px | **0.0** | the downtown skyline, doubled |
| `backdrop` | −14.9px | **0.0** | doubled |
| `leftblock` | −14.1px | **0.0** | doubled |
| `furniture` | +13.0px | **+4.0** | bins, boxes, parked cars |
| `lamps` | +13.4px | **+4.0** | "double pose" — the lampposts |

Ten values in `src/world/stages.js` and no plate pixel touched:

- `separation: 4` on **both** Underground `bg` blocks — `?tod=day` replaces
  `bg` wholesale, so it has to be stated twice.
- `towers` / `backdrop` / `leftblock` → `depth: 0.50`, night and day. They kept
  their place in the array, which is what occludes the weather. They had all
  saturated the clamp within 1.2px of each other, so there was no parallax
  between them to lose.
- Night `trees` → `0.50` and its third sway band dropped: the day half had this
  fix and the night half never got it, under a comment describing both as done.
- `edgewood-day` `skyline` → `0.50`, same fault, 4,073px of cloud overlap.

Shown to him as a four-panel day/night before/after at the same camera: three
lamp heads become two, the street sign stops reading twice, the towers resolve
to one each, PEACHTREE loses its ghost P.

**Why no harness caught it:** `cloudseal.mjs` measured at spawn only, and card
separation is `camX * (depth - BASE_DEPTH) * DEPTH_SPREAD` — zero there by
construction. It travels five positions now. See `docs/LESSONS.md` 27–30 and
`docs/NEXT_CHAT.md` §6 faults D and E.

⚠️ **Two leaks the travelled harness found on stages nobody reported**, both
pre-existing and carried as a named ratchet in the harness: `eav` 104px at
11,290m-in and `l5p` 115px at 7,200. eav's does NOT respond to this fix
(measured: with `separation: 4` on all four stages it went 104 → 142) so it is
a different fault and is undiagnosed. Separately, `seamsweep` has always
reported **l5p's plate join at a 194.1 step, 7.29x that frame's own p99, on 26
of 100 frames** — the worst number in that harness by a factor of fourteen, and
untouched.


### Audio, settings and scores — the day he tested it live (`fa72781` … `b1a9dec`)

Eight commits, all confirmed by him on the device: *"Everything plays well.
Settings works smoothly."*

- **A looping cue plays from a decoded buffer, not a media element.** He cut
  the intro himself at the bench, heard it in the game and said *"at the end of
  the loop it's a pause before the loop starts again — the loop is perfect."*
  He was comparing against `tools/loopbench.html` and comparing fairly: the
  bench uses `AudioBufferSourceNode` with `loopStart`/`loopEnd`, sample-accurate
  and butt-joined, while the game crossed two `<audio>` elements over **`LAP =
  0.9` seconds** — most of a second of bar 16 playing over bar 1, every wrap.
  Correct for a loop point nobody had listened to, where the raw join is 13x or
  104x; wrong for one he cut to be exact. Measured after: laps 0, zero silent
  frames, one cue audible at a time. It also removes the MP3 container padding
  a native element loop wraps through, and deletes the iOS failure path
  entirely — there is no second element left to refuse.
  ⚠️ **The element path stays as the fallback** and engages whenever the
  context is asleep or a decode has not landed. Two buffers are held at once
  (playing + warmed); a decoded stage track is ~35MB of Float32.
- **Two bugs of mine on the way, both caught by measurement, both worth
  remembering.** Promotion carried the element's gain across to avoid a jump
  and shipped audible music with the sound OFF — a muted element is *paused*,
  so its gain can sit at full level and still be silent; copy that onto a
  buffer, which has no pause, and it plays (bus 0.194). Then the "assertion" I
  added to setMuted cancelled the very ramp-to-zero the line above scheduled,
  so muting left it at full volume (bus 0.482). `levelOf()` is now the only
  thing allowed to decide a level, and nothing may touch the gain in setMuted.
- **Changing a setting no longer restarts the game.** *"Setting the time and
  settings shouldn't restart the whole damn game man… it shouldn't stop the
  music."* TIME OF DAY called `location.reload()`; the comment defending it
  argued the live re-resolve was a lot of machinery, which was true and beside
  the point. It turned out small: nothing outside `main.js` imports `STAGES`,
  nothing imports `TIME_OF_DAY`, every renderer reads `stage.tod` off the
  object it is handed. Load first, swap second, both halves valid throughout.
- **The intro is his own cut: 16 bars at 134 BPM from hook 57.132.** He set it
  at the bench, then heard *"a little is missing from the first beat, maybe a
  few hundred ms off"* — right again, and measurable: his 57.309 sat 182ms past
  the strong onset and 46ms short of the next, in the GAP between two hits and
  off the 8th-note grid, so the loop opened in a dip with the run-up cut away.
  The hook moved back 177ms. `CHOSEN_BARS` in `cut_loop.py` is the mechanism
  that stops the search overruling him, and a cue he picked **ships with no
  crossfade** — on his cut it measured slightly worse (1.38x vs 1.36x) while
  rewriting his first 15ms with audio from bar 17.
- **No login, and a score is never lost.** *"They never have to login again…
  it keeps up with all the scores… before they answer the contest it should
  keep all of this shit on local storage."* There was never a login. What was
  broken: `pendingRuns` lived in a variable, so runs finished before
  registering died with the tab; and a failed submit was discarded AND marked
  sent. It is a persisted outbox now (`wh_pending_runs` / `wh_sent_runs`) and a
  run leaves only on a 2xx, retrying on registration, the next run, reconnect,
  or the next visit.
- **Verification.** `outbox` (new, 13) reads the queue out of localStorage
  rather than trusting the module, and its break-test wipes the key to prove
  the survives-a-reload check can fail. `todlive` (new, 12) drives the real
  `#sTod` — `relaytod` could never see this, because it flips the setting by
  writing localStorage and calling reload() itself. `loopbench` grew to 32.
  `loopseam` was **reframed, not deleted**: grading "a lap happened" would now
  grade the absence of the fix, so it grades what the lap existed FOR.
  musicbox 11, endcue 11, loopseam 9, pausemenu 13, relaytod 26, share 12.

### Atlanta time everywhere, and a bench for his own ear (`4afd00e` … `4ef9eab`)

- **The game runs on Atlanta's clock, for everyone, everywhere.** *"The goal
  was to bring Atlanta to the world… if I'm in Australia and I'm playing this
  game, the time it is in Atlanta needs to be the time it is in this game."*
  The default was the device clock; it is now Eastern. `atlantaHour()` /
  `isNightInAtlanta()` in `src/world/stages.js` ask `Intl` for the hour in
  `America/New_York` rather than subtracting an offset, so daylight saving is
  the platform's tz database's problem and there is no March/November bug
  waiting. No `Intl` falls back to the device clock rather than throwing.
- **The setting keeps every option, renamed honestly.** TIME OF DAY is now
  `Atlanta time` (default) / `Always day` / `Always night` / `My local time`.
  The old stored `'auto'` maps to `'local'` in **both** `panel.js` and
  `timeOfDay()` — they must agree or the dropdown would say one thing while
  the sky did another. The note names the hour it is in Atlanta right now, so
  a player abroad sees why the streets are dark at noon.
- **`tools/loopbench.html` — he trims the loops himself.** *"What would be
  cool if you created a bench for me to trim each track to the perfect loop
  with a little millisecond slider… if you put the wave files from each track
  there."* Live at `/bench/`. Five cues (the four gameplay stages plus the
  intro), waveform with the trim region shaded, ms nudges, bar/beat snapping,
  `LOOP THE JOIN` playing the wrap sample-accurately from 4s out, and an A/B
  against what ships today. **It finds numbers; `cut_loop.py` still makes the
  cut**, so the loudness match, the crossfade and the five gates stay in force.
- **The bench serves the SHIPPED loops, not his masters.** The first design
  rendered fresh clips from the originals — 96-148s of each unreleased
  instrumental on a public URL against the 66-102s already there. The shipped
  cuts are the same bytes the CDN already serves and are what the game
  actually sounds like. Cost, stated per cue in the interface: a shipped loop
  can be trimmed but not extended. `--master <slot>` re-renders one cue when a
  longer loop is wanted, opt-in and one at a time.
- **Bench time is loop time.** `cut_loop.py` cuts so the hook IS the start, so
  zero on the page is the loop point and the END reads out the new length
  directly. The copied JSON still reports `hook` in ORIGINAL-file coordinates.
  A number meaning something different from what is being heard is the only
  way this tool could quietly cause a wrong cut, so it is designed out.
- **Verification.** `loopbench` (new, 21) reads the real state through
  `window.__bench` — the buffer actually handed to the audio graph, never a
  recomputation that would agree with itself. It pins the crossfade to
  `crossfade_wrap()`'s own formula sample-for-sample (worst error 2.7e-8). Its
  break-test unticks the real checkbox and **re-runs the sample-exact checks
  against that state**, which go red (head error 1.0e-1). `relaytod` 26 PASS
  after the clock change. Both deploys confirmed on the CDN.
- **Still open here:** the 2-bar duplication at the end of stage one is
  diagnosed (the first 1.5s returns at 62.895s, correlation 0.889 → 38 bars,
  62.897s) but **not cut** — his ear decides on the bench first. Tempos for
  `salvador_knowledge`, `strange_girl` and `knowledge_x_polo` are detector
  guesses and flagged as such; he knows the real ones.

### The title screen, twice over (`2bb29ef`, `eceb8b1`) — both from live photos

- **The intro's sky scars are gone.** He caught the beat before the lettering
  lands: *"can we do something about the scars and the sky before the text for
  Will Hill falls in place."* It was `title-portrait-bare.webp`, the
  intro-only plate — its letter-shaped holes were filled with per-row strips
  and then blurred, in a sky `cut_title_clouds.py` had already proved is
  textured. Two defects, both measured: the fill carried **half** the
  painting's texture (0.436 against 0.885–0.916 beside it) and the mask left
  the letters' shadow behind — the ring 2px outside it is **7.69 levels darker
  than the same row's sky**, a letter-shaped ghost in its own right.
  `tools/cut_title_bare.py` now takes the halo with the letters (`HALO_GROW`
  5, gated to stay in open sky) and fills with 24px band donors from open sky
  only — **zero** pyramid pixels. Written asset: seam **0.75** where untouched
  sky neighbours differ by 0.86, texture **0.975** of clean sky. Also fixed a
  `gradient_fix()` that had been a **no-op since it was written** (it measured
  its error on pixels the fill never wrote). Five gates now refuse `--write`,
  and `--measure` re-scores the shipped asset: the old one FAILS, this one
  passes.
- **The painting reaches the bottom of the installed app.** *"There is a black
  space at the bottom of the pwa… can we bring the image down some to cover
  that?"* Moving the image could never have covered it — the ~33px strip is
  the home-indicator inset, and it was OUTSIDE the canvas: `#game` was an
  in-flow `100dvh` block whose box stops at the safe-area line, so what showed
  was `body`'s own background. Three changes that only work together: the
  canvas is fixed and full-bleed at `calc(100dvh + env(safe-area-inset-bottom))`;
  `resize()` sizes the bitmap from the element's box, not `visualViewport` (or
  the painting would stretch 4%); and the cover fit scales on **both** axes
  with `dy` clamped so no canvas row sits above the plate's top or below its
  bottom — width-anchored cover drew 929.6px on a 932px canvas, which would
  have moved his band from the foot to the crown.
- **Verification.** `barescars` (new, 8) grades the running page at intro ticks
  30 and 90 on two metrics, because energy alone cannot see a ghost — the old
  plate scored 2.0× the belt's energy on the wordmark and passed. `titlefit`
  grew 60 → 76 with head/foot checks and a break-test that reopens the band.
  Both break-tested red against the previous build. Eleven harnesses re-run
  green, since the canvas change touches every screen.

### Touch, the ride's music, and the loop points (`df862be`, `e0551f7`, `3ca8626`, `cf9d4dc`)

- **A pad you slide off no longer sticks.** *"Sometimes when I'm moving, the
  directional pad button gets stuck… sometimes it shows like the preview zone
  as if I'm about to zoom in on it."* Movement pointers are deliberately never
  captured (capture broke sliding between pads), so a thumb that drifts onto
  the canvas and lifts there sent its `pointerup` to the canvas and `#touch`
  never heard it. Window-level release **keyed to `e.pointerId`** — the older
  version cleared every pad and broke multi-touch, which is why it had been
  removed — plus `touchend`/`touchcancel` when no touches remain, for the iOS
  paths that send no pointer event. Callout/selection suppression is now stated
  on the pads themselves rather than inherited.
- **The map music was downloading, not late.** The cue was already asked for on
  the crossing frame; `preload='none'` made the finish line the start of its
  *fetch*. `music.warm()` prefetches at 55% of the stage. Verified false at
  30%, true at 60%, file pulled before the line.
- **Loop points cut on his tempo, chosen by the audible join.** He supplied
  174 (`lonliness_2`) and 145 (`doggzzz`); both verified against onset
  autocorrelation. `ncc` proved to be the wrong selector — it picked a 44-bar
  `ui_pause` measuring 3.05× the track's own typical splice. Scoring the wrap
  itself: **stage_04 2.46× → 1.37×**, **ui_pause 3.14× → 1.17×**. His hook
  offsets kept, as he chose. `stage_01` is the worst remaining at 3.36× and
  needs its BPM from him.
- **The installed app's foot.** Two CSS attempts each moved the painting and
  neither closed it, so `resize()` now measures the shortfall against
  `screen.height` and grows the box when standalone, full-width, and short by
  an inset-sized amount. The page background is also the plate's own bottom
  edge now — measured RGB (8,10,11) against the old (10,8,16) — so any residual
  strip reads as wet street, not a bar. **Still needs his confirmation from the
  home-screen app**: Chromium cannot launch as an installed iOS app, so the
  emulated case (898px web view on a 932px screen → grows to 932, zero
  uncovered rows) is the strongest proof available here.
- **The wind was left exactly as it is**, at his instruction. `audio.js` has
  zero diff this session.

### The contest backend (`0489ce9`) — the most load-bearing work here
- **Moved off Cloudflare KV onto D1.** The board was one KV key doing
  read-modify-write. KV has no compare-and-swap, so two players finishing at
  the same moment meant the second write erased the first — a lost score with a
  prize attached — and KV's ~1 write/sec/key ceiling made a launch party a
  queue. Now an atomic upsert: `score = MAX(runs.score, excluded.score)`.
- **Read path split from write path.** `/top` cached 2s at the edge, `/submit`
  never. A hundred players make a hundred writes and thousands of reads.
- **⚠️ Fixed: entering the contest AFTER a run used to LOSE that run.**
  `lbSubmit()` returned early when unregistered and the submit fires at the
  moment of death, before the panel offers the contest. Held in `pendingRun`
  now and flushed by `flushPendingRun()` the instant they enter.
- **Hardening:** CORS pinned (was `*` — any site could enter the contest),
  replay run-ids with the `seen_runs` primary key as the lock, two honeypots
  (hidden form field + decoy `score` field), plausibility limits above the
  score recompute, fail-closed errors (it was returning raw exception text),
  and every refusal logged with a reason.
- **Dashboard** — `cloudflare/dashboard-worker.js`, its own worker on its own
  hostname, read-only on the same database. Rotatable token in the link, no
  login. Every entrant with score/phone/email/plays, live, top-N isolation,
  CSV export.

### Backgrounds
- **Clouds pass behind buildings on all four day stages** (`d6c9a69`) and on
  the title (`a075648`). Measured in the running game: 0px of cloud on any
  building, down from 1,259px on the Underground.
- **`drawFeather` moved after the cards**, so the plate's top crop line
  dissolves for the whole backdrop instead of the base alone. Improved every
  stage: day 57.7→2.9, 37.1→1.9, 69.1→2.2, 22.6→1.7; night all under 2.2.

### UX
- **The home page has real buttons, and a way straight into the contest**
  (`7e2e493`, `cec447e`). Client: *"I'm not really comfortable with how start
  game, options and music buttons are sitting. And also, from that page, I want
  someone to be able to immediately enter the contest."* Both had one cause —
  the controls were anchored to the PAINTING (OPTIONS was his painted word at
  source row 1609 of 1844), so where they landed depended entirely on how the
  cover-crop fell: 12–14px tall on every phone measured, and simultaneously
  bunched high with 73–82px of dead pavement underneath on a tall one and
  crushed against the bottom edge with a 6px gap on an SE. `homeLayout()` lays
  them out from the SCREEN instead — 44px targets, ENTER THE CONTEST as a
  highway-sign banner across the pavement with OPTIONS and MUSIC in a row
  beneath it, a one-row fallback at 34px where the road runs out, and a clamp
  so nothing ever reaches PRESS START. PRESS START stays painted; that was his
  call. Registered players get YOU'RE IN · SEE THE BOARD instead, and both
  routes use a new `flow: 'title'` so NOT NOW and BACK land back on the home
  page. ⚠️ The painted word lived in THREE files, not one — see LESSONS.
- **The leaderboard IS the ticket** (`1e8e894`, fixed `55075d2`). No plate, no
  border, no padding, no duplicate heading; BACK moved onto the cream footer
  beside ENTER. 259×561 → 336×904 on a 430px phone, zero overflow.
- **Movement pads lifted and solidified** (`ae8090c`) — 18→34px, face 0.52→0.80
  alpha, gold edge 0.34→0.58. Nav pair only; JUMP and DASH untouched.

### Sound
- **The ending music starts at the last finish line** (`527dc1f`), not at the
  tap. Cross stage four's line and the credits are already running behind the
  clear card. Matches the map-music rule already shipped.

### Tooling
- **`docs/TESTING.md`** — the test section he asked for as CAT 6.
- **New harnesses:** `endcue` `entrypaths` `introorder` `padlift` `stageflag`
  `stagesweep` `titlehome`.
- **`cut_title_options_out.py`** paints his OPTIONS off every plate that
  carries it and has an `--audit` that reports the band's contrast for every
  plate-shaped asset in `src/assets/backgrounds/` — because "the plate is
  clean" was true and the word was still on screen.
- **`stagesweep.mjs`** sweeps every screen of every stage, day and night, at
  identical camera positions — 27/30/32/34 screens — for background review.

---

## NOT DONE — the live queue

### CAT 1 — Backgrounds ✅ *all three items closed*
⚠️ **This list used to say all three were open and waiting on his markup. They
are done; the entries are kept so nobody re-opens them.**
- ✅ **Layering blemishes / the Underground doubling.** Root cause found:
  `bg.separation` existed in the renderer since `ca206e4` and **no stage ever
  declared it**, so the stage made of signage ran at the 16px default. Fixed in
  `4a1d0cc` — `separation: 4` on both Underground `bg` blocks, and the three
  far cards to `BASE_DEPTH`. Measured at the far end: towers −15.3 → **0**,
  lamps +13.4 → **+4.0**. Shown to him as a day/night before-after.
- ✅ **"The layers on the Underground appear to be gone."** Answered by the
  same measurement — the cards were all present and all *saturating the clamp
  within 1.2px of each other*, which is a set with no parallax between its
  members. That is why it read as flat AND as doubled at the same time.
- ✅ **Wrap seams.** Not a repeat problem at all: two corrupt columns at the
  left edge of `l5p-base` (luma 251.6 and 142.4 against a next column of 5.0),
  one at `edgewood-base`'s right edge. `tools/fix_seam.py --repair`, which had
  never been run on those plates. `seamsweep` L5P worst join **194.1 → 6.0**.
  Fixed in `323f812`.
- ⚠️ **One thing still open, and it is small:** `cloudseal` carries a named
  `ALLOW` ratchet for 104px on `eav` and 115px on `l5p`. Diagnosed as far as
  "a hole in the seal, not any card's parallax" (it survives muting every
  card). Closing it needs `scrub_stage_clouds.py`, which needs scipy.

### CAT 2 — Movement ✅ shipped, and the clouds now read on every day stage
Drifting clouds on the title and all four day stages — `eav-day`,
`edgewood-day`, `l5p-day` at `drift: -0.035`, `underground-day` at `-0.030`.

✅ **EAV AT NIGHT NOW MOVES.** This section used to say "night stages have no
cloud cards at all", which was false: `stages.js:283` gives EAV at night the
only night cloud card in the game, and it had no `drift` — the one set of
clouds in this project that sat dead still. Fixed.

✅ **EAV BY DAY HAD NO CLOUDS FOR THE FIRST HALF OF THE STAGE.** Measured with
`cloudseal`'s own `painted` count: **0px at every tick at spawn**, 70-316 at
25%, and only then 8,789 by 75%. Its puffs covered 25% of the plate's columns
and all of them were at the far end. `tools/spread_clouds.py` repeats the
stage's OWN puffs across the empty width — his paint, flipped and jittered,
nothing invented — taking it to 70%. Spawn now reads 71-1,028px at every tick.

✅ **NOW APPLIED TO ALL THREE STAGES THAT NEEDED IT** (edgewood always had
even coverage). What unblocked it was the seal, not the spread: the seal's
card-footprint exclusion had produced four distinct leak bugs and is GONE —
"seal the whole band and trust nothing," the skill's own sentence, taken
literally — and the bright-unsaturated exclusion is size-floored at 300px so
lit ledges stop reading as baked clouds. With that, three consecutive full
cloudseal runs hold at **eav 27-29, edgewood 0, underground 0, l5p 12-22,
with the ALLOW debt table deleted** — the first time the suite has been green
with no allowances at all. The music-duration table is also fixed (it was
grading the client's approved 08-16 re-cuts against a hardcoded 08-13 plan;
expected durations now live in `tools/cue_sheet.json` and the harness reads
the sheet — all ten match).

| stage | cloud px | column cover | spread? |
|---|---|---|---|
| `eav-day` | 11,136 → 31,059 | 25% → **70%** | ✅ |
| `underground-day` | 16,824 → 40,665 | 32% → **86%** | ✅ |
| `l5p-day` | 2,946 → 7,574 | 26% → **67%** | ✅ |
| `edgewood-day` | 6,574 | 36% | not needed |

⚠️ **DO NOT HAND-ROLL THE MEASUREMENT.** `cloudseal.mjs` computes "how much
cloud is on screen" with a three-sample noise floor, an erosion pass, a blob
floor and a camera-stability gate, at five camera positions. Two ad-hoc
attempts at the same number in one session both came back contaminated. And
**run it three times** — see LESSONS 29/30 and 34.

### CAT 3 — Sound ✅ shipped
- ✅ Ending music starts sooner.
- ✅ **Loop-seam crossfade** (`6d649c8`). Every looping cue laps two elements:
  0.9s before the end the spare starts at zero, the pair cross, and they swap
  at the seam. Native loop stays on both elements as the safety net, so no
  graph / no gesture / a missed lap all degrade to exactly the old behaviour.
  `loopseam` 5 PASS off the master bus, with a `window.__lapOff` break-test
  proving the lap is what carries the seam. Longer masters from him remain
  welcome but are no longer load-bearing.

### CAT 4 — UX ✅ shipped
- ✅ **HOW TO PLAY is the four-page swipe card he specified** (`4d0bdb6`):
  ✕ image, ✓ image, ✕ text, ✓ text per page, CSS scroll-snap, dots,
  tap-paging. The champagne lesson is a real pair now — the ✓ frame shot with
  the aura lit, bags grown and blue, and BOTH the shooter and `howpage.mjs`
  measure the blue difference before it may ship (✕ 9.3 vs ✓ 35.7 in the
  bluest 1% where the bags are). 10 PASS.
- ✅ **SHARE says MAKING YOUR CARD… while it encodes** and refuses a second
  tap; restored in `finally`.

### The Underground "layers gone" question — MEASURED, not a bug
Per-card parallax over 4000 world px: Underground spread **17.3px**, EAV (his
reference for "good") **16.4px**, every card at its own rate in correct depth
order (columns +8.5 … spire −8.3). The multiplane is alive and structurally
identical to the stage he is happy with. What changed is `4bf6d10`: the
fence-doubling fix clamped the whole deck 90px → 16px, so the pronounced
trashcan-era slide he remembers went away as the COST of killing the doubled
fence he photographed. If he wants more read, the dial is MAX_SEPARATION —
but 34px was a photographed bug, so that trade needs his eyes, not a quiet
revert.

### CAT 5 — Sign-up ✅ shipped, and now a CARD rather than a machine
Offered before a run and after death — **every start until they actually
enter**, not once — and the run reaches the board either way, which it did not
before.

His ENTER CONTEST cabinet was 853x1844 and covered the phone. It is cropped to
**853x992** at a black rule he painted (`tools/crop_entry_plate.py`) and laid
over whatever view the panel is showing: HOW TO PLAY before a run, the board
after one, per *"an overlay over how to play."* All three of his painted ways
out just dismiss it, and what they reveal is where the player was going anyway.

The crop takes his gold ENTER disc with it, so SAVE is the silver knob now,
carrying a green tick built out of his own red CANCEL button. LEADERBOARD and
RULES & PRIZES went below the cut and are gone, and NOT NOW already reaches the
board. ⚠️ **CONTEST INFO opens NOTHING as of `dad801d`** — it opened HOW TO
PLAY, which is not what its lettering says, and the client had it unwired until
there is real contest copy to point it at. That copy is blocked on Will Hill's
team, like the dates.

### CAT 9 — HOW TO PLAY is one page, and the pads render at last ✅ shipped
Four swiped pages with ~90 words became **one page**, laid out like the Jandé
instruction screen: a row list with a fixed visual column. His ✕/✓ frames all
stay — the pictures carry the lesson, so the copy is ~33 words total. Three
control rows lead it (Move / Jump / Dash), which no screen in the game had ever
taught, and the badges are the game's **own pads**.

Making them match found a live bug: `#tJump` and `#tDash` set `border-radius:
50%`, a blue scheme and a smaller font, and **none of it had ever applied** —
`#tJump` is (1,0,0) against `#touch .pad` at (1,1,0). JUMP had been a rounded
amber square, never a blue circle. Fixed the way `.move` already was. See
`docs/LESSONS.md`.

And the lesson shows **once**, not on every start — his call, closing a
question `NEXT_CHAT.md` had been holding.

### CAT 8 — The ending is his painting, whole ✅ shipped
He replaced the 1536x1024 landscape mockup with a **853x1843** SHOWTIME plate —
the same shape as the cabinet and the dashboard, so it covers a phone instead of
letterboxing more than half of it away. It carries its own title, its own eight
stat labels and its own RESTART button, and `src/render/ending.js` now draws
**nothing but eight numbers**.

The stat list took two passes: the plate first arrived with the standard
beat-em-up set (BOSSES DEFEATED, MAX COMBO), which this game cannot back, and he
relettered it rather than have his art repainted. Every word on the shipped
plate is his. RANK is gone with his say-so.

Flow, his words — *"Ending scene then Leaderboard and registration"*: the ending
plays, the board arrives over it on its own after the stats tally, and
dismissing it reveals his painting again with RESTART, which now genuinely
restarts. The crowd sway is a separate pass — *"ship it flat first"*.

### CAT 7 — The between-screens have buttons ✅ shipped
PM: *"let's add a score here"* and *"we're really not pressing jump to continue,
we're just tapping the screen."* STAGE CLEAR shows the score and a NEXT STAGE
button; GAME KNOCKED offers GET BACK UP and END RUN when a continue is left,
which removes a trap where JUMP spent one with no way to decline. Tap-anywhere
is gone. The ending keeps HIS painted PRESS START TO CONTINUE as its target —
and wiring that found a mapping bug that meant its glow had never once been on
screen (`docs/LESSONS.md` 21).

### CAT 6 — Test section ✅ shipped
`docs/TESTING.md`. Full suite green: **32 harnesses**, 458 checks, zero failures.

---

## UNDONE — tried, then removed
- **Blanking the MARTA card** to remove Will Hill's pinned score. Rejected:
  *"that blank leaderboard looks horrible… why can't you just remove his name
  and stop fucking with everything else."* Correct approach: build the ticket
  in CSS, never edit his card.
- **Intro three-beat ordering** (environment → objects → title). Blocked on a
  clean cut of the signs, hero and pole off the plate; the 23% inpaint came
  back smeared. `introorder.mjs` grades the ordering that DID ship — his name
  lands at tick 99, PLAYER ONE at 111.

---

## The database, as it actually stands

**Measured 2026-09-01, in the pre-contest pass** — read off the live database,
not carried forward:

`runs 2 · entrants 2 · run_stats 6 · seen_runs 8 · rejects 93`

The board holds **Bri 9,200** (1 play) and **Kk 8,400** (7 plays). The KCTW
29,750 row described below is gone; the table was cleared at some point after
it was written. Five tables and all six indexes present and matching
`schema.sql`.

⚠️ **`run_stats` (6) exceeding `runs` (2) is not a fault** and was checked
rather than assumed. `runs` is one row per PERSON holding their best; `run_stats`
is one row per RUN. Kk: 7 seen, 5 stats — two rows removed by the supersede
guard when a continued run beat them, which is the designed behaviour. Bri: 1
and 1. Nothing orphaned.

⚠️ **The 93 rejects were all one bug, not abuse.** Every row is
`implausible-rate`, every one a duration under 40s, none near the rate bound.
That is the 60s floor refusing honest early deaths, plus the outbox re-posting
each refused run forever. Both fixed (`b38e639`); the log will be quiet once the
worker is redeployed, which also makes it useful again as an abuse view.

The paragraph below describes the state as of `0489ce9`, kept because the
missing-stats consequence still applies to whatever rows survive:

⚠️ **Two of those four plays have no stats row, permanently.** The old
supersede path deleted a `run_stats` row unconditionally when a better score
arrived, so the 29,750 run's stats went with it before the guard
(`AND score <= ?`) went in. Consequences, so nobody reads them as live bugs:

- HIGH SCORE, RUNS and CITIES are right — they read `runs`, the board table.
- BAGS COLLECTED, ENEMIES STOMPED, DEATHS, STAGE PROGRESSION and RUNS OVER TIME
  under-report by those two runs and always will. The data is gone.
- Every run submitted from now on is intact; the guard is live and verified in
  the deployed worker.

If he wants those tiles to read clean before the contest, the honest fix is to
empty the table and start the contest from zero — not to invent rows.

---

## The DEATHS tile, MAX COMBO, and the migration that must go first

**Committed, NOT deployed.** Both workers changed, and one of them cannot be
deployed until the database is migrated — see the warning at the bottom.

**Why.** He photographed the live dashboard: *"that three is just a little too
tall for the space it occupied, and generally speaking there's gonna be
multiple digits there — maybe millions of kills once this competition starts
... it does have to fit in that space, and maybe a six digit number needs to
be able to fit in that space also."*

He was reading a real defect off a single-digit number. The DEATHS tile is the
only place on his plate where four values share one panel with three painted
labels, so it is the only place with boxes narrow enough to tear: the total
had 111px and the three sub-numbers 63px each, against 268px or better
everywhere else. Rendered at contest scale the total came out `.237.89` with
both ends sheared and the three sub-numbers ran through each other.

- All four boxes widened into the room his own lettering leaves — total to
  118px (beside the word DEATHS, stopping 7px short of his D), the three to
  74px each, still centred on his labels at x500.5 / 587 / 667.5.
- Two new sizes on the type scale, `.vm` 2.45cqw and `.vt` 1.55cqw, both
  picked from arithmetic and not taste: this monospace advances 0.602em a
  character, so nine characters (`9,999,999`) come to 113px and 72px. Six
  digits — what he asked to fit — clear both with a third of the box spare.
  The 4% left over at nine digits is deliberate: his phone is Safari with its
  own metrics, and a box that passes at 99.9% in Chrome has measured nothing.
- The total stays 56% larger than the three it adds up, which is what he
  asked for: *"it could be larger than those numbers, but it does have to fit
  in that space."*

**MAX COMBO**, a fourth row in OTHER METRICS: *"underneath BAGS LOST I wanna
add MAX COMBO there, because I plan on working a combo system into the game."*

⚠️ **This is the only label on that page not drawn by him**, and it is worth
knowing why. The chips are cut out of his own pixels, the expanded table's
heading is a crop of his panel — the only other lettering the stylesheet puts
on screen is CLOSE, on an overlay that is not on his plate at all. OTHER
METRICS is his painting and there is nowhere to put a fourth row except on it.
So the label is his own type spec, measured rather than guessed: his labels
start at x443, their caps are 10px, and they advance 7.45px a character
(CHAMPAGNE BOTTLES is 17 chars over 125px, BAGS LOST 9 over 65 — 8 characters,
60px). That is a 12.4px face, 1.454cqw of his 853px plate. The row lands at
his own pitch (label inks y1317, 1343, 1370, so the fourth is y1394) and
clears the panel border at y1411 by 6px. **It is the last row that panel
holds** — a fifth would sit on the border.

**There is no combo system in the game yet, so it reads 0.** The contract both
tallies now agree on is one `combo` event per run carrying that run's best
chain in `n` — one event, not one per link, so a 200-stomp chain costs the log
one event instead of 200. Capped at 9,999 server-side; like every other column
in `run_stats` it is player-reported and is not evidence.

### ⚠️ The database must be migrated BEFORE the dashboard worker is deployed

`schema.sql` is `CREATE TABLE IF NOT EXISTS`, which does **nothing** to the
table that already holds his 29,750. Deploy the new dashboard worker without
migrating and its funnel query fails with `no such column: max_combo`, `/data`
500s, and the page goes blank.

```
bash tools/deploy_backend.sh              # macOS / Linux / Git Bash
.\tools\deploy_backend.ps1                # Windows PowerShell
```

**It needs no install.** `wrangler` was not on his machine and the script
stopped dead on it; the usual fix, `npm i -g wrangler`, then needs a NEW
terminal before PowerShell finds the command, which is a second dead end at
the same hour. So the script uses a global `wrangler` when there is one and
falls back to `npx --yes wrangler` when there is not — no install, no PATH
change, one download into the npm cache on first use. Node.js is the only real
prerequisite, and this repo already builds with Vite, so it is there.

The one thing it cannot do for him is authorise:

```
wrangler login          # or: npx wrangler login
```

It opens a browser — authorise the Cloudflare account that owns the contest.
The script names the right form of that command in its own error if the
database read comes back unauthorised.

⚠️ A global `wrangler` can also be visible to PowerShell and invisible to Git
Bash — npm puts global commands in `%APPDATA%\npm`, which PowerShell has on
PATH and Git Bash often does not. The `.ps1` bridges that PATH across before
it hands off, so if the script says wrangler is missing, it is missing.

⚠️ **He is on Windows PowerShell, where there is no `bash`** — this shipped as
bash only and died on the first real run with *"The term 'bash' is not
recognized"*. The `.ps1` is a locator, not a second implementation: it finds
the bash that Git for Windows bundles and runs the same tested script. A
PowerShell rewrite would be an unrun second copy of the refusal logic, and the
refusal path is the one part that only matters on the day it fires.

That is the whole backend deploy now, and it enforces the order rather than
asking anyone to remember it: it reads the LIVE schema, applies whatever in
`cloudflare/migrations/` has not landed, **reads the schema back to confirm
the column is really there**, and only then deploys — dashboard first
(read-only, so a mistake surfaces where only he is looking), then the game
worker. Any failure stops it before a single deploy, so the live workers and
the live schema never disagree. `--check` reports and changes nothing.

Its six paths were exercised against a stub `wrangler` before it shipped —
column missing, column present, migration failure, migration reporting
success while the column never appeared, "duplicate column name", and the
full happy path — because a script whose whole job is refusing to deploy has
to have been watched refusing.

By hand, if it is ever needed:

```
wrangler d1 execute will-hill-contest --remote \
  --file=cloudflare/migrations/001-max-combo.sql
```

Every existing row reads 0, which is correct — nothing emitted a combo event
when those runs were played.

### STAGE PROGRESSION — measured, reported, then fixed when he asked

Two rounds, and the order matters. First: *"Why did you mess with the stage
progression? I wasn't even asking you to edit stage progression."* Correct —
one CSS line had gone in uninvited and was reverted immediately. **No stat
anywhere was touched; the big numbers in the screenshots were stub JSON in a
headless browser and never went near D1.** Then, having seen the
measurement: *"fix stage prog to live."*

The measurement was that those four values printed `N (P%)`, where N is the
run count — the percent is indeed always 100 on the top row, but the count is
not. His bar track ends at x353 and this panel's right border is x420 (a
continuous vertical line, checked down the whole panel, not read off a
screenshot), so there are **61px** there for a string that wants 115px at six
figures. It tore at a **three-digit run count** — the first afternoon of the
contest — and the old box also overhung his border by 14px. No font size
closes a 54px deficit; the string had to lose the count or the percent.

**The percent went.** He painted it twice already: the length of the bar *is*
the percentage, and his own axis letters it 0% / 50% / 100% directly
underneath. The count is the only thing in that box his artwork does not
already say. Six figures now fit where three did not, the box sits inside his
border, and it is right-aligned like every other value column on the page —
which also makes the gap self-adjusting, so a full bar and a seven-character
number still leave 8px between them where flex-start left 3px.

⚠️ **If he wants the percent back it is one line** in `draw()` — but the box
cannot hold both, so it would mean giving up six-figure run counts.
`dashfit` now lists **zero** known-open boxes, and that emptiness is
load-bearing: the day something is added back to that list it needs a reason
and a place it is written up.


---

## The combo system — shipped, and deliberately worth nothing

Client: *"can you add the combo counter into the game so it actually counts?
...or actually a combo system."*

**Consecutive stomps without landing.** HUD reads `xN COMBO` from x2 up, a
chime a semitone higher per link layered over the punch, best-of-run carried
to `MAX COMBO` on the dashboard and to lifetime stats on the device.

**The mechanic was already in the game and nothing was reading it.** A stomp
pogos him off at vy -10.5 with a fresh air jump; that bounce flies 40 ticks and
carries **256px** at run speed, against a generator minimum enemy spacing of
**256px**. A chain clears the tightest spacing by nothing at all, before the
free air jump is spent — which is exactly the right difficulty, and is why the
rule is "without landing" rather than a forgiving timer. Both numbers measured
by `tools/harness/combo.mjs`, not read off the constants.

### ⚠️ It scores ZERO, and that was his call

Asked directly, with the trade-off: every score is recomputed server-side
against a measured 61,650 ceiling, a 70,000 refusal threshold and a
400-per-second rate check, so a combo bonus risks a great run being refused
mid-contest as `implausible-rate`. He chose **no points**. The chain changes
how a run feels and what the dashboard can say; it touches nothing that decides
the prize. `ceiling.mjs` still measures 15/15 and `combo.mjs` fails if a chain
ever moves the score by a single point.

**Points are a fine idea once the contest closes** — combo multiplies the stomp
value only, ceiling re-measured, the Will Hill calibration comments updated.
Not while a prize is live.

### ⚠️ The bug the harness caught, worth not repeating

The chain-reset line was written beside a near-identical `player.onGround` test
that lives inside `if (isRelay())`. It read perfectly and shipped a combo that
**reset only under a dev flag nobody plays** — it counted up all run and never
cleared. Every check but one went green. The generic lesson: `main.js` has more
than one `onGround` test and they are not in the same block, so proximity is
not membership.

### Still to deploy

Nothing server-side changed for this — the `max_combo` column and both workers
are already live. The GAME is what needs publishing now:
`bash tools/deploy.sh` (or Git Bash on Windows) to push `dist/` to `gh-pages`.
Until then MAX COMBO on the dashboard stays 0, correctly: nothing in the live
build emits a combo event yet.

---

## ON HOLD — his side

Nothing on this list can be finished without him:

- **⚠️ D1 database + both worker deploys. NOT a KV namespace any more.**
  ```
  wrangler d1 create will-hill-contest
  wrangler d1 execute will-hill-contest --remote --file=cloudflare/schema.sql
  # paste the id into wrangler.toml AND wrangler.dashboard.toml
  wrangler deploy -c cloudflare/wrangler.toml
  wrangler deploy -c cloudflare/wrangler.dashboard.toml
  wrangler secret put DASH_TOKEN --name will-hill-dashboard   # openssl rand -hex 24
  ```
  Then set `LB_BASE` in `src/net/leaderboard.js` to the deployed worker URL.
  Until this ships the board is genuinely empty and says so.
- **Cloudflare rate limiting + Turnstile rules**, and a billing alert.
- **Contest dates** — `CONTEST_START`/`CONTEST_END` are still `0`, which the
  worker reads as "not configured, allow everything".
- ~~**AutoSprite API key / the flannel on the fall clip**~~ — **DONE.** The
  pose was regenerated with the scenery banned by name and composed back into
  the atlas; only the fall clip's three `fit` numbers changed, and `origin`,
  `frameSize` and the cell are byte-identical. Verified frame by frame against
  idle: white tee, red cap, olive cargos, no flannel, no manhole. This entry
  sat here describing a fixed problem until the client asked "we already have
  the new fall sprite, why is that even an issue" — he was right.
- **The 317MB screen recording** needs "Anyone with the link" sharing.
- **Longer MP3s**, if he prefers that to an engine crossfade.
- **RARƎ + prodbyKCTW logos**, and the original artist for menu art.
- **Real-iPhone checks:** music actually sounding, haptics actually felt, the
  Dynamic Island fix, and the lifted pads under his own thumb.
- **Manual top-3 review before paying out.** No amount of code makes a public
  web game uncheatable; the prize is claimed on a real phone, so eyeball the
  winners' score against the measured ceiling first.

---

## Decisions he made, so they don't get re-litigated

- Buttons go **on the card**, bottom.
- Empty board shows **"BE THE FIRST"**, not a blank card.
- **Will Hill is NOT pinned** on the leaderboard. The 50,000 benchmark was
  removed at his instruction; `withWillHill()` filters every pinned row.
- The MARTA card says **MARTYR** and stays that way.
- Champagne relay is **off** the title card — dev tool only.
- Title screen carries **only** PRESS START, OPTIONS, MUSIC.
- **The dashboard is a separate link**, not attached to the game, shared with
  whoever he chooses — no login.
- Contest correctness outranks aesthetics; the only look-and-feel issues that
  matter up front are ones a developer or a keen-eyed player would call poor
  quality.

---

## Harnesses

```
ceiling dashfit dashglow dashload daylamps daynight endcue entrypaths
graphwire idleflex introorder joinshot musicbox musiccheck optionsmenu padlift
panelnav pausemenu relay relaytod seamsweep share stageflag stagestrip
stagesweep titlefit titleintro
```

`dashfit` is the newest and the narrowest: it fills the dashboard from the
worker itself at two data scales and two screen widths and fails if any value
is wider than the box he painted for it. Nothing else could see that class of
bug — `dashload` grades the page under a crowd of ROWS, and it is the DIGIT
count, not the row count, that tears those boxes.

**14 graded, 210 checks, all green:** ceiling 15, daylamps 12, endcue 11,
idleflex 8, introorder 4, musicbox 11, optionsmenu 12, padlift 11, panelnav 13,
pausemenu 13, relaytod 26, share 12, titlefit 60, titleintro 12.

**7 are report-only** — `daynight graphwire joinshot musiccheck relay seamsweep
stagestrip` print tables and contact sheets for a human and have no pass/fail
line. A mechanical sweep shows them as NO VERDICT; that is not a failure.

Load-bearing beyond what they look like: `titleintro` and `musicbox` prove the
sign-up offer never eats an intro-skip or a first game. `entrypaths` proves a
run reaches the board whichever order someone enters in — the bug it was
written for was live and silent.

---

## Immediate next step

Everything is pushed and deployed. Next in build order:

1. **HOW TO PLAY** as the four-page swipe card, page 4 re-shot with the aura lit.
2. **His stage markup** → fix the layering blemishes as one batch.
3. Loop-seam crossfade, and the SHARE spinner.
