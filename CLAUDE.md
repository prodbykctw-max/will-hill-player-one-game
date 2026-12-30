# CLAUDE.md — Will Hill: Player One

Architecture and conventions for working on this repo. Read `docs/GDD.md` first for game design; this file is about how the code/repo is organized.

## ⛔ STOP — `docs/CHECK_FIRST.md`, before anything else

**Three sessions work this repo at once and none of you can see the others'
chat.** Read `docs/CHECK_FIRST.md` and run its check block BEFORE you start
work, BEFORE you merge to main, and BEFORE you deploy. It also carries who is
who (name the branch, never "the other chat"), and the standing rule that
**August 26 is not a deadline**.

It was written the day two sessions independently root-caused the same loading
complaint, and one of them had already built a whole service worker before
noticing the other had shipped a fix an hour earlier and left it findings by
name. Nobody was wrong. Nobody checked.

## ⛔ HARD RULE — any document generated for this project

**Never address a named person in a generated document, in either direction.** No "For Scoon," no "prepared for [name]," no third-person narration about who it's for ("what Scoon is inheriting"), no second-person voice performing a letter to them ("here's what you're inheriting"). Write it as plain factual reference material — what's true, what's live, what a reader needs to know — and let whoever it's handed to be whoever it's handed to. This applies to internal-facing docs (ops handoffs, status reports) same as anything client-facing.

It's specifically the addressee framing (naming who it's for, narrating about them, writing AT them) that reads as generated and is never wanted here, in this repo, in any chat, going forward, without needing to be raised again.

**A document does the one job it was asked to do, and nothing else.** Client, after a handoff document kept drifting toward selling the work instead of just describing how to operate it: *"This is an instructions guide, not a sales ad or a reaffirming document."* If something is asked for as instructions for running a system, it is instructions for running that system — not a pitch for how solid the work is, not reassurance that it's "real" or "tested," not scene-setting narrative. Cut anything that isn't in service of the stated job, even if it's true and even if it reads well.

That includes never volunteering, in a business-facing document (a handoff, a client-facing status page — anything read by someone outside this project's own working process):
- **How the work gets built** — no "built with an AI coding assistant," no engineering-process explanation of any kind.
- **Open bugs, unfinished design questions, or other unresolved internal business** — no "open items" section, no punch list. That belongs in the repo's own internal docs (`docs/STATUS.md` and friends).
- **What it costs to run, or that it's cheap/free.** Telling a paying client their product runs on infrastructure that "costs nothing at this scale" undercuts the value of what they're paying for — leave infrastructure economics out entirely.

If a reader explicitly asks about any of these, that's a different, direct question — answer it directly. The rule is against including it unasked, not against ever discussing it.

## Guardrail — read this first

**NEVER `git add -A` on the `gh-pages` deploy branch.** A past project in this workspace (`once-upon-a-time` / Jandé) leaked real reference photos and an account cache onto a public branch this exact way; its history had to be purged via an orphan force-push. `tools/deploy.sh` stages explicit paths only and rebuilds `gh-pages` as a fresh orphan every run — don't bypass it with a manual `git add -A` + push.

## Reuse before you build

Before building a new system, look for an existing one we can reuse or extend.

1. Search this repo first, including its other branches (`git fetch origin`, then `git grep`).
2. Then check the owner's other repos. Many of them already have the same kinds of parts: full screen handling, page transitions, leaderboards, rate limits, offline support, 3D people, cars and film finish.
3. If something close exists, extend it. Build new only when nothing fits, and say in the pull request what you found and why it did not fit.

## Architecture

- **Modular `src/` + Vite build**, not a single hand-maintained HTML file. Chosen specifically to avoid the dead-parked-experiment drift that accumulated in the Jandé repo (a Phaser+Vite scaffold and two Godot projects sat unused alongside its real single-file source). One source tree, one build target (`dist/`).
- Vite's asset import system content-addresses (hashes) imported assets automatically — this replaces the hand-rolled `externalize_assets.py` content-addressing step the Jandé project needed.
- `assets/` (raw reference art, 3D source, AutoSprite/Tripo3D exports) is ignored **by default, not by rule**. The point is to stop unwanted *exposure*, not to block recordkeeping — a blanket ban was losing irreplaceable work. The test: **if losing the file means the work cannot be rebuilt, commit it.** Currently kept: **42 tracked files** — nine `will-hill-pixel` sheets (downed, fall, hit, idle, jump, knockback, perform, run, walk), the `fall-v2` regeneration alongside the pose it was driven from, twelve enemy sheets (enemy_a/b/c × defeat/idle/stomp/walk), the brand files and prodbyKCTW's voice recording. `assets/ui-concept/` is negated too and is where the client's MARTA-cabinet mockups go. Re-downloadable packs and build scratch stay ignored. (This said "the four SIDESCROLLER sprite sheets" long after the reaction clips and every enemy sheet were added — `git ls-files assets/ | wc -l` is the check.) See `.gitignore` for the negation pattern (`/assets/*`, not `/assets/` — git will not descend into an excluded directory). Composed game-ready assets live in `src/` and are hashed into `dist/` at build time.

- **`public/bench/` is generated, never committed** (`.gitignore` has it).
  ⚠️ Since 2026-09-29 the game's music is Will Hill's four instrumentals,
  shipped whole from `src/assets/music/will-hill/` — there are no cut loops
  left for the bench to serve, so `build_loopbench.py` and `cut_loop.py`
  describe the previous prodbyKCTW loops (git history, and `previous` in
  `tools/cue_sheet.json`) until someone re-points them.
  `tools/build_loopbench.py` writes it from `tools/loopbench.html` plus the
  loops in `src/assets/music/`; when it has been generated, the next
  `tools/deploy.sh` run carries it at `/bench/` along with the game.
  ⚠️ It is only published when someone has actually run the generator first —
  this line used to state it as always-published, while none of the seven
  deploys on 2026-08-18 contained it and live `/bench/` 404s. Re-run
  `build_loopbench.py` before a deploy when the bench needs to be up. Two things it does deliberately: it serves the SHIPPED
  loops rather than re-rendering the client's master tracks, so the bench adds
  nothing to what is public (`--master <slot>` opts one cue out of that, for
  when a loop needs to get *longer*); and it strips the comments out of the
  published copy, because `vite.config.js`'s stripper only ever sees
  `index.html` and these ones quote the client word for word.

## Process this repo follows

This project follows the `game-dev-pipeline` skill (`~/.claude/skills/game-dev-pipeline/SKILL.md`) — a reusable 5-phase process (Concept & Style → Environment/World → Tooling & MCP selection → Repo Scaffold → Asset Pipeline & Deploy) developed alongside this repo's own scaffold and meant to apply to future game projects too. ⚠️ That one lives on the client's own machine, NOT in this repo, so a container cannot read or update it — anything learned that belongs there has to be handed over deliberately.

### Skills this repo owns (`.claude/skills/`, versioned with the code)

Written FROM this project's mistakes, and kept in the repo so they travel with it:

- **`backdrop-multiplane`** — cutting a flat plate into parallax cards, and everything the clouds took a week to teach: why a card is wholly in front or wholly behind, why a blue sky flood runs down a building's shadowed face, how to tell a stone pier from a cloud, and why sealing too much kills the weather.
- **`game-harness`** — measuring a running game without lying to yourself. Deterministic frame capture, noise floors, master-bus audio (never `!el.paused`), polling instead of sleeping, and how to tell a harness bug from a product bug. Read this BEFORE writing a new check.
- **`contest-leaderboard`** — a leaderboard with a real prize on it: identity, server-side score validation, why KV lost scores and D1 does not, entry-flow ordering, the anti-abuse layers, and the separate admin dashboard.

When one of these is proved wrong or incomplete by new work, update the skill in the same commit as the fix. A skill that documents a superseded decision is worse than no skill.

## Leaderboard/backend

The contest leaderboard is real, load-bearing scope — see `docs/GDD.md` "Leaderboard & contest" for the full design (replay/event-log score validation, public name+score / private phone+email split, 3-day contest window).

**It runs on Cloudflare D1, not KV.** ⚠️ The KV design is gone and should not come back: the whole board lived in one key, read-modified-written per submit, and KV has no compare-and-swap — two players finishing together lost a score, with a prize attached. D1 makes "keep the highest" an atomic upsert. Schema in `cloudflare/schema.sql`.

Two workers, deliberately separate:
- `cloudflare/leaderboard-worker.js` — public. Serves `/top` (cached 2s) and takes `/submit` (never cached). Origin-locked, replay-protected, honeypotted.
- `cloudflare/dashboard-worker.js` — the admin view, its own hostname, read-only, reached by a rotatable token in the link. Never fold this into the game worker: that is the endpoint under load and the one an attacker already has a URL for.

**Both ARE deployed and answering** — `will-hill-leaderboard` and `will-hill-dashboard` on the client's Cloudflare account, D1 `will-hill-contest` migrated, `LB_BASE` wired to the workers.dev URL in `src/net/leaderboard.js:27`. ⚠️ This paragraph said "Neither is deployed" long after the 2026-08-16 deploy, and it has now misled a session into telling the client his backend was down TWICE — `docs/MERGE_STATE.md` ("The contest backend is DONE — stop telling him to deploy it") documents the first time. Verify against the live account (`workers_list`, `GET /top`), never against this file. RE-deploying or touching the live account remains an explicitly-confirmed step, not something to run automatically.

## Docs, and the dev doors

`docs/` is the written record and each file has one job:

| file | what it is for |
|---|---|
| `STATUS.md` | **start here.** Everything shipped, open, undone, on hold, and who is blocked |
| `TESTING.md` | how to run the harness suite, what each one protects, and the on-device checklist |
| `GDD.md` | the design — mechanics, scoring, the contest |
| `LESSONS.md` | mistakes already made here, so they are not made twice |
| `TECHNIQUES.md` | reusable methods |
| `HANDOFF.md` | the long-form running log |

**Dev URL flags** — URL only, never a button, nothing a player is ever shown:
`?relay=1` (CHAMPAGNE RELAY: no enemies, no pit deaths, aura always lit),
`?stage=1..5` (one-indexed; out of range falls through to stage one),
`?tod=day|night`, and `?lb=<url>` which is **DEV-build only** and folded to
dead code by Vite in production. `tools/harness/stageflag.mjs` grades both that
they work and that a plain URL is still the player's game.

## Reference project

`C:\Users\Owner\Documents\once-upon-a-time` (the Jandé game) is the sibling project this one borrows proven patterns from — deploy script shape, `.gitignore` conventions, leaderboard UI/UX pattern (`#overlay`/`#ovName`/`#ovBoard`, `saveRun`/`lbSubmit`/`lbTop`/`fillGlobalBoard` in its `index.html`). When in doubt about a convention, check there first before inventing a new one.
