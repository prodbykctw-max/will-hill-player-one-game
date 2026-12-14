// Will Hill: Player One — entry point + game-state orchestration.
// Ties together the ported engine pieces (core/, world/, entities/,
// render/) into an actual playable loop. See docs/GDD.md for design,
// CLAUDE.md for architecture, and the PHASE 2 plan for what was ported from
// Jandé's Action RPG mode vs. reskinned/simplified for Will Hill.

import { createLoop } from './core/loop.js';
import { createCamera } from './core/camera.js';
import { createInput } from './core/input.js';
import { advanceAnim } from './core/animate.js';
import { createPlayer, stepPlayer, stepKnockedDown, isInvulnerable, isChampagne, grantInvulnerability, trip, CHAMPAGNE_SECONDS, PLAYER_SPRITE } from './entities/player.js';
import { createAudio } from './audio/audio.js';
import { WALK_SPEED, RUN_SPEED } from './core/physics.js';
import { ENEMY_SPRITES, updateEnemy, resolveEnemyCollision } from './entities/enemy.js';
import { beginStompOut, stepStompOut, splitStompers } from './entities/knockdown.js';
import { overlapsPlayer, PROP_SPRITES, createDroppedBag, BAG_VALUE, CHAMPAGNE_MULT } from './entities/collectibles.js';
import { createLevel, buildRunway, genAhead, finishLineX } from './world/generator.js';
import { STAGES, resolveStages, timeOfDay } from './world/stages.js';
import { T, FLOOR_R, SLAB_R, FALL_DEATH_Y, isSolid } from './world/tilemap.js';
import { CHAR_DRAW_H } from './world/scale.js';
import { createRenderer } from './render/renderer.js';
import { createBackdrop } from './render/backdrop.js';
import { createUndercroft } from './render/undercroft.js';
import { createHud } from './render/hud.js';
import { createMartaMap, routeDistance } from './render/martamap.js';
import { createEnding, statsFrom, ENDING_IMAGES, ENDING_CARDS, RESTART as ENDING_RESTART,
  SRC_W as ENDING_W, SRC_H as ENDING_H, ENDING_SAFE, rowsShown as endingRowsShown }
  from './render/ending.js';
import { createStillScene } from './render/stillscene.js';
import { createCredits } from './render/credits.js';
import { createTitle, TITLE_IMAGES,
  INTRO_TICKS as TITLE_INTRO_TICKS } from './render/title.js';
import martaMapArt from './assets/backgrounds/marta-map.webp';
import { loadImages } from './render/images.js';
// ⚠️ signupOffered/markSignupOffered/localRuns are deliberately NOT imported
// any more. They were the two guards on the pre-run sign-up gate and both are
// retired: the offer now repeats every start until the player actually
// enters. leaderboard.js still exports them — the stored `wh_signup_offered`
// key is harmless and other callers may want the latch — but main.js reads
// registration and nothing else. See beginFromTitle().
import { createRunLog, lbSubmit, bankLocalRun, isRegistered, hasPendingRun,
  recordRunStats, pendingRunCount, flushPendingRun, contestIsOpen } from './net/leaderboard.js';

// NOTHING TO OFFER — already entered, or the contest is over. Client: "make it
// to where the contest doesn't pop up in the app anymore cause it's closed if
// it's closed." Every door that used to choose between the sign-up form and
// the board asks this instead of isRegistered(), so a closed contest routes
// exactly like a player already in: straight into the run, straight to the
// board. The switch is the dashboard's (net/leaderboard.js contestIsOpen).
const nothingToOffer = () => isRegistered() || !contestIsOpen();
import { createPanel, soundEnabled, setSoundEnabled,
  sfxEnabled, setSfxEnabled, howToSeen, markHowToSeen } from './ui/panel.js';
import { ARROW_L, ARROW_R, BAG_ICON, TUTORIAL_LESSONS, TUTORIAL_ORDER, TUTORIAL_PICTURES, TUTORIAL_VOICE, TUTORIAL_VOICE_HOLD, nextTutorialTrigger }
  from './world/tutorial.js';
import { createHaptics } from './core/haptics.js';
import { STAGE_SLOTS, MAP_SLOTS, MANIFEST } from './audio/music.js';
import { isRelay, setRelay } from './core/relay.js';
import { glide } from './ui/glide.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const renderer = createRenderer(ctx, canvas);
const backdrop = createBackdrop(ctx, canvas);
const undercroft = createUndercroft(ctx, canvas);
const hud = createHud(ctx, canvas);
const martaMap = createMartaMap(ctx, canvas);
const ending = createEnding(ctx, canvas);
const credits = createCredits(ctx, canvas);
const still = createStillScene(ctx, canvas);
const title = createTitle(ctx, canvas, still);
const haptics = createHaptics();
const input = createInput(haptics);
const audio = createAudio();
// Two switches, restored independently — see setSfxEnabled in ui/panel.js.
audio.setMuted(!soundEnabled());
audio.setSfxMuted(!sfxEnabled());

// PRESSING A THING SHOULD FEEL LIKE PRESSING A THING. One helper rather than
// two calls at every site, because the two halves are one idea and the way
// they drift apart is somebody adding a button and remembering only the sound.
//
//   press()   you touched a control
//   commit()  that control did something irreversible-ish — a run started, a
//             form saved, a stage was left behind
//   back()    you went the other way
function press() { audio.click(); haptics.tap(); }
function commit() { audio.confirm(); haptics.confirm(); }
function goBack() { audio.back(); haptics.tap(); }

// THE PANEL — leaderboard, contest sign-up, settings. Opening it pauses the
// run and takes the pads away with it (syncPads only shows them on `playing`),
// so there is never a frame where you can see controls over a dialog.
const panel = createPanel({
  onClose: () => {
    // A sign-up offered on the way INTO a run must not eat the run. Whether
    // they entered or tapped NOT NOW, closing the panel is the green light.
    if (state.pendingRun) { state.pendingRun = false; startRun(); return; }
    if (state.screen === 'paused' && state.resumeTo) resume();
  },
  onSoundChange: (on) => audio.setMuted(!on),
  onSfxChange: (on) => audio.setSfxMuted(!on),
  onHapticsChange: (on) => haptics.setEnabled(on),
  // On demand from SETTINGS — see showCredits(). Closes the panel first so
  // the roll isn't racing a cabinet screen still drawn underneath it.
  // The roll grows out of the CREDITS button (ui/glide.js): the canvas is the
  // view it opens. Same two calls as before, a frame late like every glide.
  onShowCredits: () => glide(() => { panel.close({ instant: true }); showCredits(); },
    { from: document.getElementById('btnCredits'), to: () => canvas, dir: 'in' }),
  // ── TIME OF DAY APPLIES NOW, LIVE, WITHOUT RESTARTING ANYTHING ───────
  //
  // ⚠️ THIS USED TO CALL location.reload() AND THAT WAS WRONG. The comment
  // that lived here argued a reload "is not a cop-out" because re-resolving
  // eight plates, ~60 multiplane cards, the sky, the lighting rig and the rain
  // live is a lot of machinery for one setting. All true, and all beside the
  // point. The client: "setting the time and settings shouldn't restart the
  // whole damn game man, it shouldn't reset everything, it shouldn't stop the
  // music. Nothing, no changes or edits in the game should restart the whole
  // game." A reload stops the music, drops the audio graph he had to gesture
  // to unlock, empties the panel and blinks the screen — to change a sky.
  //
  // IT TURNED OUT TO BE SMALL. Nothing outside this file imports STAGES, and
  // nothing anywhere imports TIME_OF_DAY: every renderer reads `stage.tod` off
  // the stage object it is handed, freshly, per frame. So the whole switch is
  // "swap the four stage objects and have the images for them ready".
  //
  // LOADED FIRST, SWAPPED SECOND, so there is never an in-between. The other
  // half's plates are fetched while the current ones stay live and playable;
  // only once they have all decoded do STAGES and `images` change, in the same
  // tick. Hit START in the middle of that and you get the half you were
  // already in, correctly, rather than a stage with holes in it.
  onTimeOfDayChange: (choice) => {
    const midRun = ['playing', 'paused', 'riding', 'stageClear'].includes(state.screen);
    if (midRun) return false;      // panel keeps the "next run" note
    return applyTimeOfDay(choice);
  },
  haptics,
  audio,
});
// Browsers keep an AudioContext suspended until a real gesture, so a key or
// touch is what actually starts the audio thread.
//
// Try autoplay where allowed; otherwise retry both WebAudio and the media
// element within real gestures. A running context alone does not mean Safari
// has allowed the music element to play. Repeated play of the same cue is safe.
audio.tryAutostart();
// A Start press is allowed to finish unlocking audio even if that same press
// moves a slower phone back onto the loading screen. Older Safari commonly
// accepts media on touchend/click rather than pointerdown; without this latch,
// the release half of Start was discarded by the loading guard below.
let startAudioRequested = false;
{
  const EVENTS = ['keydown', 'keyup', 'pointerdown', 'pointerup',
                  'touchstart', 'touchend', 'click'];
  const unlock = () => {
    if ((state.screen === 'loading' && !startAudioRequested) || document.hidden) return;
    if (soundEnabled() || sfxEnabled()) audio.unlock();
    if (soundEnabled()) audio.music.play(cueForScreen());
  };
  for (const ev of EVENTS) {
    window.addEventListener(ev, unlock, { passive: true });
  }
}
const camera = createCamera();

function resize() {
  // ⚠️ MEASURE THE BOX, NOT THE VIEWPORT — they are not the same rectangle
  // any more and the difference is exactly the bug the client photographed.
  //
  // #game is `position: fixed; inset: 0` (see index.html), so its box now
  // spans the physical screen including the home-indicator strip, while
  // visualViewport still reports the safe area — 34pt shorter on his iPhone.
  // Sizing the bitmap off the viewport would leave the CSS box scaling a
  // too-short bitmap up to fill it: the black band would be gone and the
  // whole painting would be stretched by 4% instead, which is the mistake
  // that got made once already with letterbox filler and was thrown out.
  //
  // clientWidth/clientHeight are that box, in CSS px, from the element
  // itself. visualViewport stays as the fallback for the first frame if the
  // element has not been laid out yet (clientHeight 0 would give a 1px
  // canvas and a divide-by-zero in the fit).
  const vv = window.visualViewport;
  const w = canvas.clientWidth || (vv ? Math.round(vv.width) : window.innerWidth);
  let h = canvas.clientHeight || (vv ? Math.round(vv.height) : window.innerHeight);

  // ⚠️ IN THE INSTALLED APP THE BOX CAN STILL COME UP SHORT, AND THE CSS
  // CANNOT ALWAYS TELL. He reported the strip again after
  // `calc(100dvh + env(safe-area-inset-bottom))` shipped and visibly moved the
  // painting down: whatever his standalone reports, the two together are not
  // reaching the foot of the screen. Rather than guess a third time at which
  // unit is lying, measure the disagreement and close it — `screen.height` is
  // the physical screen, and a full-width standalone web view owns all of it.
  //
  // Fires only when there IS a shortfall, only in standalone, only in
  // portrait-ish full width, and only for a gap small enough to be an inset
  // (never a resized window). Worst case it draws a few px of wet street past
  // the bottom edge, which is nothing; the alternative is the bar he keeps
  // photographing. The overrides let a harness prove the path — Chromium
  // cannot launch as an installed iOS app — the same way __safeTopOverride
  // proves the island path in stillscene.
  const standalone = typeof window.__standaloneOverride === 'boolean'
    ? window.__standaloneOverride
    : ((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true);
  const scrH = window.__screenHeightOverride
    || (window.screen && window.screen.height) || 0;
  const scrW = (window.screen && window.screen.width) || 0;
  if (standalone && scrH > h && scrH - h <= 80
      && (!scrW || Math.abs(window.innerWidth - scrW) <= 2)) {
    canvas.style.height = scrH + 'px';
    h = scrH;
  }

  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  camera.resize(canvas.width, canvas.height);

  // ⚠️ AND PUBLISH THE BOX, BECAUSE THE CABINET WAS GUESSING IT AND GETTING
  // IT WRONG. #panelCard.cabinet cover-sizes itself off
  // `100lvh + env(safe-area-inset-top) + env(safe-area-inset-bottom)`. In a
  // standalone launch with viewport-fit=cover, lvh ALREADY contains both
  // strips, so adding them inflated the height term by ~93px and the card by
  // ~43px of width — wider than the screen, and the ALERT panel fell off the
  // right edge. Client, with a PWA screenshot: "the cabinets on the PWA seem
  // to be a tad bit large because of the alerts button is not visible."
  //
  // Everything above has already done this measurement properly, including
  // the standalone shortfall the CSS was trying to compensate for. So the
  // cabinet stops guessing and uses this. One number, one place, and the
  // cabinet covers exactly the box the canvas covers — never more.
  // ⚠️ THE VIEWPORT, NOT THE CANVAS. The canvas is deliberately stretched past
  // the visible screen so the PAINTING reaches the foot of the phone; the
  // cabinet must not inherit that. Sized off the stretched canvas it came out
  // 457px wide on a 430px screen — 14px of the plate lost off each side,
  // which is still the ALERT panel gone, just less of it.
  //
  // Covering only the viewport is safe because #panel is `inset: 0` with its
  // own rgba(6,5,10,0.82) scrim: anything the card does not reach shows that
  // scrim over the title art, never bare page. The strip in question is under
  // the home indicator in any case.
  try {
    document.documentElement.style.setProperty('--vp-h', window.innerHeight + 'px');
  } catch (_e) { /* the CSS fallback keeps the old behaviour */ }
}
// ── WHERE THE MOUSE IS, FOR HIS EYES TO FOLLOW ───────────────────────────
//
// Client: "when I move the mouse on the home screen... I want Will Hill's
// eyes to follow the mouse." Desktop only, and it stays null until a real
// mousemove arrives — a phone never sends one, so the pupils stay exactly
// where he painted them and nothing about the touch build changes.
//
// ⚠️ `pointermove` would ALSO fire for a finger dragging on the glass, which
// would make the eyes twitch mid-swipe on a phone. `mousemove` from a real
// mouse is what is wanted, and a touch that synthesises one arrives with
// no movement history, so the `movementX/Y` guard drops those too.
let mousePos = null;
window.addEventListener('mousemove', (e) => {
  if (!e.movementX && !e.movementY && mousePos) return;
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return;
  mousePos = { x: (e.clientX - r.left) * (canvas.width / r.width),
               y: (e.clientY - r.top) * (canvas.height / r.height) };
}, { passive: true });

window.addEventListener('resize', resize);
// ⚠️ iOS Safari does not reliably fire `resize` on <window> when its own
// address bar/toolbar toggles — only on visualViewport. Without this, the
// drawing buffer can sit stale one tap behind the CSS box (see the 100dvh
// comment in index.html for the matching CSS-side half of this fix).
if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
resize();
// ⚠️ THE INSTALLED APP CAN RESOLVE ITS INSETS A BEAT LATE. The client's PWA
// screenshot showed a 59pt black band below the painting and clipped button
// feet on a build whose CSS calc AND standalone stretch were both live —
// meaning the box was measured before iOS had settled its geometry, and no
// later event re-ran the measurement. So the boot re-measures on a short
// schedule; each re-run is a no-op when nothing changed, and the last one is
// well past any launch animation. orientationchange re-measures after the
// rotate settles, for the same reason.
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

// ── HEAL THE SHRUNKEN INSTALLED-APP VIEW (2026-12-14) ───────────────────
//
// His SHOWTIME screenshot: a dead 59pt band at the foot of the installed app,
// exactly the island/status-bar height, with the page clipped at its top edge.
// That is WebKit's standalone bug: after the software keyboard closes (the
// contest form is the one place this game raises it) — and on some launches —
// innerHeight / visualViewport / 100dvh drop by the top inset and stay there
// for the session. Nothing a stylesheet does reaches past it. What does: flip
// `display` on a full-height element with a forced reflow in between, which
// makes WebKit re-measure the view. Runs only in standalone, only when the
// view is measurably short of the screen, and only on the moments the bug is
// born (keyboard closing, launch, coming back to the app). When the flip
// changes nothing, reservedBottom() still keeps every control above the dead
// strip, so the worst case is the band — never a control cut off.
function healViewport() {
  try {
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
    const scrH = (window.screen && window.screen.height) || 0;
    const scrW = (window.screen && window.screen.width) || 0;
    if (!standalone || !scrH) return;
    if (Math.abs(window.innerWidth - scrW) > 2) return;          // portrait, full width only
    if (scrH - window.innerHeight <= 4) return;                 // not stuck
    const el = document.documentElement;
    const prev = el.style.display;
    el.style.display = 'none';
    void el.offsetHeight;                                       // synchronous reflow
    el.style.display = prev;
    void el.offsetHeight;
    window.scrollTo(0, 0);
    resize();
    setTimeout(resize, 200);
  } catch (_e) { /* never let a repair attempt break the game */ }
}
document.addEventListener('focusout', (e) => {
  const t = e.target;
  if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) setTimeout(healViewport, 160);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') setTimeout(healViewport, 250);
});
window.addEventListener('pageshow', () => setTimeout(healViewport, 250));
setTimeout(healViewport, 1300);
setTimeout(resize, 300);
setTimeout(resize, 1200);
setTimeout(resize, 3000);

// ── ?probe=1 — THE GEOMETRY, PRINTED ON THE SCREEN ──────────────────────
//
// The bottom band has now been fixed "for sure" three times, each on a
// different theory of which height unit was lying, and the client's phone
// keeps producing photographs the theories say are impossible. resize()'s
// own comment already states the rule this flag enforces: rather than guess
// a FOURTH time, measure — on the exact device, in the exact shell. A URL
// flag (never a button, like ?stage) overlays every number the sizing chain
// reads, so his next screenshot IS the diagnosis. DOM, not canvas, so it
// works even when the canvas itself is sized wrong.
//
// ⚠️ THE ONE PLACE IT HAS TO SURVIVE THE URL BAR. Every other case where
// this class of bug bit — the black band under the home indicator, "OPTIONS
// sliced off" — was reported from the INSTALLED app, and an installed app's
// icon launches its manifest's fixed start_url, which cannot carry a query
// string typed into Safari beforehand. So an installed launch could never
// self-diagnose: the flag would only ever have shown the reading from
// Safari's OWN chrome, which reserves the exact space the bug is about,
// making a Safari-tab probe read clean regardless of whether the installed
// shell is broken. `?probe=1` in Safari now ALSO arms a stored flag so the
// SAME device's home-screen icon picks it up on its next open — one visit
// to a plain URL, then the reading comes from the actual standalone shell.
// `?probe=0` disarms it again.
try {
  if (/[?&]probe=1\b/.test(location.search)) localStorage.setItem('wh_probe', '1');
  else if (/[?&]probe=0\b/.test(location.search)) localStorage.removeItem('wh_probe');
} catch (_e) { /* private browsing or a blocked store; the URL flag still works this load */ }
if (/[?&]probe=1\b/.test(location.search)
    || (() => { try { return localStorage.getItem('wh_probe') === '1'; } catch (_e) { return false; } })()) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:8px;top:35%;z-index:9999;'
    + 'background:rgba(0,0,0,0.75);color:#9f9;font:12px/1.5 monospace;'
    + 'padding:8px;white-space:pre;pointer-events:none;border:1px solid #4a4';
  document.body.appendChild(el);
  const envProbe = () => {
    const t = document.createElement('div');
    t.style.cssText = 'position:fixed;top:0;width:0;height:env(safe-area-inset-top,0px)';
    const bo = document.createElement('div');
    bo.style.cssText = 'position:fixed;bottom:0;width:0;height:env(safe-area-inset-bottom,0px)';
    document.body.append(t, bo);
    const r = { top: t.getBoundingClientRect().height, bot: bo.getBoundingClientRect().height };
    t.remove(); bo.remove();
    return r;
  };
  setInterval(() => {
    const e = envProbe();
    const vv = window.visualViewport;
    const standalone = ((window.matchMedia
      && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true);
    el.textContent = 'GEOMETRY PROBE\n'
      + `inner  ${window.innerWidth}x${window.innerHeight}\n`
      + `vviews ${vv ? Math.round(vv.width) + 'x' + Math.round(vv.height) : '-'}\n`
      + `cssbox ${canvas.clientWidth}x${canvas.clientHeight}\n`
      + `bitmap ${canvas.width}x${canvas.height}\n`
      + `screen ${window.screen ? window.screen.width + 'x' + window.screen.height : '-'}\n`
      + `env    top ${e.top.toFixed(0)}  bottom ${e.bot.toFixed(0)}\n`
      + `standalone ${standalone}`;
  }, 500);
}

const RIDE_TICKS = 150; // ~2.5s on the train between neighbourhoods — the
// baseline for a normal one-arm hop, not a fixed length for every ride.
// RIDE_BASE_DIST is that hop's own route distance (measured off eastlake ->
// edgewood, the shortest leg), so rideTicksFor() below can tell "a normal
// stop" from "the whole red line".
const RIDE_BASE_DIST = 110;
// ⚠️ Client: "that northside train moves really fast... it looks like a
// glitch." It was arithmetic, not a drawing bug: every ride used to sweep
// t=0..1 over this SAME fixed duration no matter how far the route actually
// runs (see routeDistance() in render/martamap.js), and the L5P -> Buckhead
// finale leg is ~495px against ~87-143px for every other leg — 3.5x to 5.6x
// farther in the same 2.5s. This scales the ride's length to match, clamped
// so a short hop is NEVER shortened (min 1x — no other stage's ride changes,
// same rule as the difficulty rebalance) and the finale never drags past
// 3x (~7.5s) — "a little longer, slower, but not that fast", not a full
// proportional ~12.5s.
function rideTicksFor(fromId, toId) {
  const ratio = routeDistance(fromId, toId) / RIDE_BASE_DIST;
  return Math.round(RIDE_TICKS * Math.min(3, Math.max(1, ratio)));
}
const GEN_LOOKAHEAD_COLS = 24; // stream this many columns beyond the camera's right edge

const state = {
  stageIndex: 0,
  level: null,
  player: null,
  score: 0,
  // ── MONEY IN THE BANK vs MONEY IN HAND ──────────────────────────────
  // Client: "banking at each finish line, robbery only risks the current
  // stage's pocket." Everything held when a finish line is crossed locks
  // into `banked`; an enemy can only knock loose what was picked up SINCE
  // the last finish line (score - banked). His tester's five-stage run
  // ending at $950 off one late hit is the run this rule exists for.
  banked: 0,
  hearts: 3,
  screen: 'loading', // loading | title | playing | paused | riding | stageClear | gameOver | complete
  resumeTo: 'playing', // what pausing interrupted, so resume goes back to it
  screenT: 0,
  tick: 0,
  // ── THE FRONT DOOR ───────────────────────────────────────────────────────
  // The game opens on a black card that says TAP ANYWHERE, and that tap does
  // three things at once: it lets the browser release the sound, it starts the
  // theme, and it sets the title card building itself. Client: "I'd rather it
  // just be a black screen at the beginning that says tap anywhere, and that
  // initiates the sliding in of all the components and layers, and then that
  // becomes where I press start — by then the music should already be playing."
  //
  // Which is a better design than what it replaces, where the card assembled
  // itself on load and the tap was a separate thing afterwards. The theme now
  // comes up WITH the world instead of after it.
  //
  // `introTapped` latches once for the session. `introAt` is the tick the
  // assembly started from, reset on every later return to the title so the card
  // rebuilds itself each time you come back to it — the black page does not
  // come back, because by then the sound is already on and it would be a gate
  // asking for something it already has.
  introTapped: false,
  introAt: 0,
  runLog: createRunLog(),
  // ── THE COMBO CHAIN ────────────────────────────────────────────────────
  // Client: "I plan on working a combo system into the game."
  //
  // `combo` is the chain in the air right now; `comboBest` is the best of
  // this run, which is what the dashboard's MAX COMBO reads. Deliberately
  // TWO numbers: the live one has to fall to zero the instant he lands, and
  // the run's best must survive that, a death, and a continue.
  //
  // ⚠️ IT SCORES NOTHING, ON PURPOSE. Every point in this game is recomputed
  // server-side and checked against a MEASURED ceiling (61,650 perfect,
  // 70,000 refused) and a 400/second rate limit. A combo bonus would move
  // both, re-open the Will Hill calibration, and risk refusing a genuinely
  // great run mid-contest as "implausible-rate". So the chain is a flourish
  // and a statistic — it changes what the run FEELS like and what the
  // dashboard can say about it, and touches nothing that decides the prize.
  combo: 0,
  comboBest: 0,
  // ── THE LIVE TUTORIAL ───────────────────────────────────────────────────
  // `dialogue` is the active Will Hill text box, or null — see
  // world/tutorial.js and the trigger/advance code in update()/draw() below.
  // `tutorialFired` is which lessons this RUN has already shown, so a lesson
  // does not repeat if the player walks back and forth past it; it resets
  // per run (startRun()), not per stage-1 continue, so a died-and-continued
  // player is not taught what they already read minutes ago.
  dialogue: null,
  tutorialFired: new Set(),
};

// DEV ONLY — a handle on the live state, so a headless browser can drive the
// game into states that are deliberately hard to reach: the knockdown needs
// enemies standing over you at the moment you run out of hearts, and a pit
// fall needs you to walk into a specific hole. Checking those by playing to
// them by hand is how they went unverified long enough to ship broken.
// Vite folds `import.meta.env.DEV` to false and drops this from the build.
// The camera goes too. A verification pass that wants two builds to draw the
// SAME frame has to pin the camera, and pinning the player is not enough —
// the camera lerps toward him in both axes, so a few px of difference in
// where he came to rest shifts the whole frame and swamps whatever was
// actually being compared.
if (import.meta.env.DEV) {
  window.__game = state; window.__camera = camera; window.__audio = audio;
  // ⚠️ THE HELD RUN, EXPOSED FROM HERE AND NOT RE-IMPORTED. A harness that
  // does `await import('/src/net/leaderboard.js')` gets a SECOND instance of
  // the module under Vite dev — the app's copy is fetched with an HMR
  // timestamp on the URL and a bare specifier is a different URL — so it reads
  // a `pendingRun` that is always null and reports the held run as lost. This
  // hook hands out the app's own copy.
  // `pendingRunCount` and not just `hasPendingRun`: the single-slot bug that
  // dropped a 25,800 run was invisible to a boolean — one run was held right
  // up until a second one silently replaced it, and "true" was the honest
  // answer both times. A harness can only catch that by counting.
  // lbSubmit and flushPendingRun go through the door too, so the OUTBOX can
  // be graded without playing four stages to reach a death. Handing out the
  // app's own copy is the whole point — `await import()` under Vite dev gives
  // a SECOND module instance whose queue is always empty, which once had a
  // harness reporting a held run as lost when it was fine.
  window.__lb = { hasPendingRun, pendingRunCount, lbSubmit, flushPendingRun };
  // The title's controls are geometry, not constants — the OPTIONS word's
  // placement is three caps against the live window — so the harness asks the
  // screen where it put things rather than re-deriving it and grading its own
  // arithmetic. That mistake has already cost this project a day.
  window.__title = title;
  // THE REAL FUNCTION, not `state.stageIndex = n`. A harness that assigns the
  // index without rebuilding the level leaves `state.level` pointing at the
  // previous stage and the next frame throws on `reading 'id'` — which has
  // already happened once, to a harness that was then quietly measuring a
  // frozen loop. Anything that wants stage four gets the same door the game
  // uses.
  // Deferral-aware since the first-load split: sprites and stages load AFTER
  // the title now, and a harness jumping straight to stage 3 must get the
  // same held door the game gives a player — not a bare stage. Async, so
  // page.evaluate awaits it transparently; rides the loaders' own cooldowns.
  window.__startStage = async (i) => {
    while (!restLoad.done() || !stageArtReady(i)) {
      const f = pumpLoads();
      if (f) await f;
      else await new Promise((r) => setTimeout(r, 250));
    }
    startStage(i);
  };
  // The loaded image set. A card whose file failed to resolve is SILENTLY
  // skipped by the renderer — it simply never appears — so a harness checking
  // an assembly needs to be able to ask whether the art is actually there
  // rather than infer it from a screenshot that looks plausible.
  Object.defineProperty(window, '__images', { get: () => images });
  // THE LIVE TIME-OF-DAY SWAP, graded through these two. `__tod` is the half
  // the stage objects are ACTUALLY in this instant — not what localStorage
  // says, which was true the whole time the setting appeared broken — and
  // `__panel` lets a harness prove the panel survived the switch, the entire
  // point being that nothing restarts and nothing is thrown away.
  Object.defineProperty(window, '__tod', { get: () => (STAGES[0] ? STAGES[0].tod : null) });
  window.__panel = panel;
  // ── THE LIVE TUTORIAL'S OWN DOOR ───────────────────────────────────────
  // Reaching all five lessons for real means walking the whole procedural
  // layout of stage one, hitting a pothole, a gap, a ninja and a bottle in
  // whatever order the seed puts them — playable, but not something a
  // harness should have to choreograph just to prove the ADVANCE state
  // machine (reveal → skip → next page → close → mark-seen) behaves.
  // `__tutorialOpen` opens any lesson directly, same door `state.tutorialFired`
  // already gets driven through (it's a plain Set on the exposed `state`,
  // mutable same as anything else on `window.__game`); `__tutorialAdvance`
  // is the exact function a JUMP press or a canvas tap calls. See
  // tools/harness/tutorial.mjs.
  window.__tutorialOpen = openTutorialDialogue;
  window.__tutorialAdvance = advanceTutorialDialogue;
  // Which of the two bubble treatments draws — for putting them side by side.
  window.__bubbleStyle = (v) => { bubbleStyle = v; };
  // A getter, not a value — same reason `__images` a few lines down is one.
  // `TUTORIAL_TICKS_PER_CHAR` is a `const` declared further down this file;
  // reading it eagerly HERE, before that line has run, is the temporal dead
  // zone and throws before the game ever boots.
  Object.defineProperty(window, '__tutorialTicksPerChar', { get: () => TUTORIAL_TICKS_PER_CHAR });
  // A getter, not a value: `images` is declared with `let` further down and
  // reading it here would hit the temporal dead zone and kill the module.
  Object.defineProperty(window, '__titleImages', { get: () => images });
  // WHERE THE HOLES ARE, IN SCREEN SPACE — the same question drawPitMouths
  // answers, answered from the same numbers rather than re-derived. A harness
  // that recomputes FLOOR_R * T * zoom for itself is grading its own
  // arithmetic, and this project has paid for that mistake more than once.
  // Returns one entry per run of missing floor currently on screen:
  //   x, w     the mouth, in canvas px
  //   top      the road surface — the top of the throat
  //   slab     the thickness of the slab band below it, which is the band the
  //            undercroft does NOT cover and where the backdrop shows through
  window.__pits = () => {
    const lv = state.level;
    if (!lv || state.screen !== 'playing') return [];
    const z = camera.zoom;
    const top = camera.groundScreenY();
    const slab = SLAB_R * T * z;
    const c0 = Math.max(0, Math.floor(camera.x / T) - 1);
    const c1 = Math.min(lv.genC - 1, Math.floor((camera.x + camera.vw) / T) + 1);
    const out = [];
    let c = c0;
    while (c <= c1) {
      if (isSolid(lv.map, c, FLOOR_R)) { c += 1; continue; }
      let end = c;
      while (end + 1 <= c1 && !isSolid(lv.map, end + 1, FLOOR_R)) end += 1;
      const sx = (c * T - camera.x) * z;
      const sw = (end + 1 - c) * T * z;
      if (sx + sw > 0 && sx < camera.vw * z) out.push({ x: sx, w: sw, top, slab });
      c = end + 1;
    }
    return out;
  };
}

let images = null; // { player, enemy, eav, edgewood, l5p, underground }
// ⚠️ DECLARED HERE, NOT BESIDE THE LOAD THAT FILLS IT. draw() reads this on
// its very first frame and the loader lives at the bottom of the file — a
// `let` down there would put the whole boot inside a temporal dead zone and
// throw before a pixel appeared. This file has been bitten by exactly that
// twice (the menuButtons hook, and buildIosSwitch).
let bootPlate = null;
// ⚠️ A LATCH, BECAUSE THE ERROR SCREEN USED TO SURVIVE LESS THAN ONE FRAME.
// Handed over by the BACKDROPS / DEPLOY chat with the evidence attached: the
// boot's .catch painted the red card ONCE, from outside the loop, while
// loop.start() was already repainting at 60fps — and with `images` still null,
// draw()'s `state.screen === 'loading' || !images` branch covered it with the
// LOADING card on the very next rAF. So EVERY boot failure presented as
// "loading…", which is verbatim what the client and his tester reported.
// Measured by them: a 404 on a boot asset left the canvas at the LOADING
// palette (0.3% lit), never the red one.
// Setting a latch the draw loop checks is what makes the error stick.
let bootError = null;

function startStage(i) {
  const stage = STAGES[i];
  state.stageIndex = i;
  // Per stage, not per run: each one warms its OWN map cue partway through
  // (see the finish-line check in update). Left set, only stage one would
  // ever prefetch and every later ride would be back to fetching at the line.
  state.mapWarmed = false;
  state.level = createLevel(stage, i);
  // Baked street tiles are keyed by column/row, and every stage restarts at
  // column 0 — so without this the new stage would blit the old one's asphalt.
  renderer.invalidateTiles();
  buildRunway(state.level);
  genAhead(state.level, camera.vw / T + GEN_LOOKAHEAD_COLS);

  state.player = createPlayer(3 * T, (FLOOR_R - 4) * T);
  state.player.hearts = state.hearts; // carry hearts across stages within a run
  // Clear the stomp-out beat, or a death on stage 2 replays stage 1's.
  state.stompT = undefined;
  state.stompers = [];
  state.dust = [];
  camera.x = 0;
  camera.y = 0;
  state.screen = 'playing';
  state.screenT = 0;
  // The ambience follows the stage: three of these plates are rain-slicked
  // night streets and the Underground is a clear afternoon.
  audio.ambience(stage.bg.rain || 0);
}

// ONE CONTINUE PER RUN. Restart from the top of the stage you went down on,
// keeping the money you had banked. Deliberately one, and deliberately per
// RUN rather than per stage — it is the way back in now that the pause menu
// no longer offers a restart, without turning a contest run into unlimited
// retries. It is recorded in the replay log, so a continued run is legible
// to the leaderboard rather than hidden from it.
const CONTINUES_PER_RUN = 1;

// ── WHAT "START" MEANS — ONE ROUTE, TAP OR KEY ─────────────────────────────
//
// Client, spelling the order out: "once you hit start game, you should be
// presented with registering for the contest with an option to skip if you
// want to, and then you should be presented with the instructions on how to
// play and then you can go." So START is no longer a synonym for startRun():
// it is the head of a three-stop chain — CONTEST → HOW TO PLAY → run — and
// the run is only ever launched by the far end of it (panel onClose, holding
// `state.pendingRun`).
//
// ⚠️ IT LIVES IN A FUNCTION BECAUSE THERE ARE TWO STARTS. The pointer handler
// on the title card and the keyboard/JUMP path both mean START, and the gate
// used to exist only on the pointer one — so anybody who pressed Space, or
// tapped the JUMP pad on the title, walked straight past the sign-up that the
// tap path stopped at. One function, both callers, no second door.
//
// ⚠️ AND IT ASKS EVERY TIME, NOT ONCE. It used to latch on `signupOffered()`
// — one NOT NOW and the offer never came back, ever, on any visit. Client:
// "ask again next time they start until they're registered." So the only
// thing that retires the ask is actually entering. The old
// `localRuns().length` guard is gone with it for the same reason: it made the
// gate unreachable for the exact person it exists for, a brand-new player,
// who by definition has no runs banked yet.
//
// The one guard that stays is `introDone`. A tap during the title assembly
// means "skip this animation", and a skip must stay a skip — landing a
// first-time player on a contact form because they were impatient is how this
// was broken the first time.
// START is an independent audio-on trigger, including returning players
// whose saved switches were off. Later settings changes still work normally.
function enableStartAudio() {
  startAudioRequested = true;
  setSoundEnabled(true);
  setSfxEnabled(true);
  audio.setMuted(false);
  audio.setSfxMuted(false);
  audio.unlock();
  audio.music.play(cueForScreen());
}

function beginFromTitle() {
  enableStartAudio();
  const introDone = (state.screenT - state.introAt) > INTRO_TICKS;
  if (!introDone) { startRun(); return; }
  state.pendingRun = true;        // whatever they choose, the run follows
  // ── WHAT STILL STANDS BETWEEN THE TAP AND THE RUN ────────────────────
  //
  // The contest, until they enter it — that offer repeats every start, his
  // instruction, and it is the whole point of the gate.
  //
  // ⚠️ HOW TO PLAY IS NO LONGER A STOP ON THIS CHAIN. It used to be the
  // second door — CONTEST → HOW TO PLAY → run — with its own once-ever latch
  // (howToSeen()) deciding whether the second door opened. Client: "replacing
  // the gameplay how to play instruction section completely with the portion
  // of the first stage where Will Hill describes how to play with talk
  // bubbles." The lesson now happens IN stage one (world/tutorial.js,
  // triggered from update()'s 'playing' branch), gated by the same
  // howToSeen() latch from the other side — so it still only teaches once,
  // ever, it just does so live instead of on a screen between the tap and
  // the run. Somebody already entered has nothing left to answer here: the
  // run just starts, and OPTIONS → HOW TO PLAY still opens the panel as a
  // recap on request (ui/panel.js).
  if (nothingToOffer()) {
    state.pendingRun = false;
    startRun();
    return;
  }
  panel.open('form', { flow: 'start' });
}

function startRun() {
  // THE RUN HOLD — the one canvas exit from the title. The title shows on
  // pass-1 art alone; a run needs REST (sprites, props, stage one). Whoever
  // taps START before REST has landed goes back to the LOADING card, and
  // update()'s loading branch starts the run the moment the art is in — or
  // escalates to the error card if the loads are failing outright, because
  // no failure may present as eternal LOADING.
  if (!restLoad.done()) {
    state.pendingBootRun = true;
    state.screen = 'loading';
    state.screenT = 0;
    pumpLoads();
    return;
  }
  state.pendingBootRun = false;
  state.score = 0;
  state.banked = 0;
  state.hearts = 3;
  state.continues = CONTINUES_PER_RUN;
  // Distance is banked per stage. The HUD's readout is the CURRENT stage's
  // and resets with it, so the ending board needs its own running total or
  // it would report only the last stage he walked.
  state.distanceM = 0;
  state.combo = 0;
  state.comboBest = 0;
  state.runLog = createRunLog();
  state.runLog.start();
  // The results are offered ONCE per run, on the ending. Without a latch,
  // dismissing the board would reopen it on the next frame and the RESTART
  // button underneath could never be reached.
  state.resultsShown = false;
  // Fresh run, fresh teaching — see the note on `tutorialFired` above. Stage
  // 1 re-teaches everything on a from-the-title restart even if a previous
  // run this session got partway through the lessons; only ACTUALLY seeing
  // every one of them, ever, retires it for good (howToSeen()).
  state.tutorialFired = new Set();
  state.dialogue = null;
  startStage(startStageIndex());
}

// ── ?stage=1..4 — START WHERE YOU NEED TO LOOK ───────────────────────────
//
// Client, wanting to inspect the backgrounds rather than play them: "add me
// to champagne relay back so I can look at them that way, and I guess I'll
// screenshot any locations." CHAMPAGNE RELAY (core/relay.js, `?relay=1`)
// already takes the enemies and the pits out of his way — but he still had to
// walk stages one, two and three to reach the Underground, which is where he
// found the thing he wanted to photograph.
//
// Same rule as `?relay=1`: URL only, no button, nothing a player is ever
// shown. It is one-INDEXED because it is typed by a human on a phone — the
// Underground is stage 3 on his list, not stage 2. Out-of-range or missing
// falls through to the real beginning, so a typo costs a normal run and not
// a broken one.
function startStageIndex() {
  if (typeof location === 'undefined') return 0;
  const m = /[?&]stage=([1-9])\b/.exec(location.search);
  if (!m) return 0;
  const n = +m[1];
  // ⚠️ OUT OF RANGE FALLS THROUGH TO STAGE ONE, IT DOES NOT CLAMP. Clamping
  // was the first version and it silently answered `?stage=9` with Little 5
  // Points — a fat-fingered 9 would have dropped him at the last stage
  // wondering why the URL lied. Landing at the ordinary beginning is a typo
  // he can see.
  return n >= 1 && n <= STAGES.length ? n - 1 : 0;
}

function confirmPressed() {
  return input.jump();
}

// ── THE LIVE TUTORIAL: OPEN / ADVANCE ───────────────────────────────────
//
// Rendered in draw() (drawTutorialBubble), triggered and frozen from update()
// (see the 'playing' branch above) — this pair is the state machine for the
// box in between: which page is showing, how much of it has typed out, and
// what a JUMP press or a tap does about it. See world/tutorial.js for the
// words and for which lesson fires when.

// Roughly 30 characters/second at 60fps — fast enough not to feel like a
// wait, slow enough that "press to skip the reveal" is a real choice and not
// the only thing anyone ever does.
const TUTORIAL_TICKS_PER_CHAR = 2;

function openTutorialDialogue(id) {
  return {
    id,
    pages: TUTORIAL_LESSONS[id],
    pictures: TUTORIAL_PICTURES[id] || [],
    page: 0,
    pageT: 0,
    // Seeded from whatever JUMP is doing RIGHT NOW, not `false`. The lesson
    // can open on a tick where JUMP is still physically held from an earlier
    // press, and starting `wasDown` false would read that held key as a
    // brand new press and turn the page before it had ever been on screen.
    wasDown: confirmPressed(),
  };
}

// A press (JUMP, or a tap anywhere while the bubble is open — see
// handleCanvasPress) finishes revealing the current page if it is still
// typing, else turns it — closing the bubble after its last page and
// retiring the tutorial for good via markHowToSeen(), the latch OPTIONS →
// HOW TO PLAY reads to know it is only a recap now.
function advanceTutorialDialogue() {
  const d = state.dialogue;
  if (!d) return;
  const text = d.pages[d.page];
  const shown = Math.min(text.length, Math.floor(d.pageT / TUTORIAL_TICKS_PER_CHAR));
  if (shown < text.length) {
    d.pageT = text.length * TUTORIAL_TICKS_PER_CHAR;
    return;
  }
  if (tutorialHeld(d)) return;
  if (d.page + 1 < d.pages.length) {
    d.page++;
    d.pageT = 0;
    return;
  }
  state.tutorialFired.add(d.id);
  state.dialogue = null;
  if (TUTORIAL_ORDER.every((lessonId) => state.tutorialFired.has(lessonId))) markHowToSeen();
}

// A card whose take the player has to hear out (TUTORIAL_VOICE_HOLD) does
// not turn while he is still saying it — the press is simply not taken, and
// the ▼ stays off until it would be. Held ONLY while that take is audibly
// playing (audio.voicePlaying): muted, not yet decoded, or a suspended
// context holds nothing, so this can never strand a player on the card.
function tutorialHeld(d) {
  const take = (TUTORIAL_VOICE[d.id] || [])[d.page];
  return !!take && TUTORIAL_VOICE_HOLD.has(take) && d.voiced === d.page
    && audio.voicePlaying(`instructions/${take}`);
}

// ── WILL HILL TALKS ────────────────────────────────────────────────────
//
// Client: "Add some voiceover elements for his character to have throughout
// the game", and then: "the voice lines, they're folded perfectly, so can we
// just make them match the instructions and where their places should be",
// and "randomize... each respectively... it should never just get stuck on
// repeating the same thing." So each of his folders (src/assets/voice/)
// speaks at exactly the moment it is named for, the intro cards each speak
// their own take, and every other moment deals its takes at random, never the
// same one twice running (audio.voice):
//   instructions   each intro card, its own take
//   jump-on-ninja  a stomp          hit-by-ninja  an enemy takes a heart
//   power-ups      a champagne bottle (all six takes — the folder IS the
//                  power-up, and champagne is the game's only one)
//   stage-clear    the stage-clear card        loss  GAME KNOCKED
// The one judgement on top: enemy defeats happen constantly, so they speak on
// a chance (about 1 in 3) with a 7-second gap, so a line still means
// something the tenth time. That includes an AIR DASH that lands his feet in
// the stomp box — client: "make sure it applies to when you dash on the
// enemy's head too" — which needs nothing extra here: entities/enemy.js
// resolves a dashing descent into the stomp box as a 'stomp', so it arrives
// at the same line below (voice.mjs proves it through the loop). The rest
// happen a handful of times a run and always speak. audio.voice() already
// refuses to talk over itself.
let lastSaid = -1e9;
function say(group, { chance = 1, gapMs = 0, force = false } = {}) {
  const now = performance.now();
  if (!force && (Math.random() >= chance || now - lastSaid < gapMs)) return false;
  if (!audio.voice(group, { force })) return false;
  lastSaid = now;
  return true;
}

// While he drops onto the street before the lesson opens: gravity only.
const NO_INPUT = { left: () => false, right: () => false, jump: () => false, dash: () => false };

// ── PAUSE ────────────────────────────────────────────────────────────────
// Menu buttons are rebuilt each frame so they track the canvas size; their
// rects are what the pointer handler hit-tests against.
const menuButtons = [];
// ── AND THE BETWEEN-SCREENS HAVE BUTTONS NOW TOO ────────────────────────
//
// PM, watching someone play: "we're really not pressing jump to continue,
// we're just tapping the screen to continue so should we just add a next
// stage button?"
//
// He was right twice over. Tapping anywhere HAS worked all along — the
// pointer handler has had a branch for it — so the card's "press JUMP to
// continue" was describing one of two live inputs and naming the one nobody
// used. And neither of them was visible: there was nothing on the screen that
// looked like it could be pressed.
//
// So STAGE CLEAR and GAME KNOCKED get real buttons, drawn exactly like the
// pause menu's so the player only has one thing to learn, and tap-anywhere is
// gone. Same array shape as menuButtons and hit-tested the same way.
const screenButtons = [];
// ⚠️ HOOKED HERE, NOT UP WITH THE OTHER DEV HOOKS. `menuButtons` is a `const`
// declared in this section, so touching it from the block near the top of the
// file lands in the temporal dead zone and throws before the game ever boots.
// The pause menu rebuilds its rects every frame, so a harness has to READ
// them rather than recompute them; the panel needs a door that is not a tap
// on a canvas coordinate.
if (import.meta.env.DEV) {
  window.__menuButtons = menuButtons;
  window.__screenButtons = screenButtons;
  window.__panel = panel;
}

function pause() {
  // ⚠️ AND NOT WHILE WILL HILL IS TALKING. Same modal reasoning as
  // `if (panel.isOpen) return;` in update() — a tutorial box already froze
  // the world (see the 'playing' branch's early return there), so letting
  // PAUSED stack on top of it would draw one overlay over another for no
  // reason and give resume() two different things it might be resuming
  // back into.
  if (state.screen !== 'playing' || state.dialogue) return;
  state.resumeTo = state.screen;
  state.screen = 'paused';
  state.screenT = 0;
}

function resume() {
  if (state.screen !== 'paused') return;
  state.screen = state.resumeTo || 'playing';
  state.screenT = 0;
}

function hit(rect, x, y) {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

// One press path for the pause control and the menu. Canvas coordinates must
// be scaled from CSS pixels or every hit-test is wrong on a HiDPI screen,
// where the backing store is larger than the element.
//
// Older WebKit either has no PointerEvent constructor or refuses to treat a
// script-created PointerEvent as a media-unlocking gesture. Keep the actual
// game action in a coordinate-based function so the iOS haptic overlay below
// can call it directly from the player's real touch instead of manufacturing
// a second event. The touchstart fallback covers older Safari without making
// current browsers handle both touchstart and pointerdown for one press.
const CANVAS_PRESS_EVENT = typeof window.PointerEvent === 'function'
  ? 'pointerdown' : 'touchstart';

function pressPoint(e) {
  return (e.touches && e.touches[0])
    || (e.changedTouches && e.changedTouches[0])
    || e;
}

// A rect painted on the canvas (canvas pixels) as the page sees it (client
// pixels) — what the panel needs to grow out of, and shrink back into, a
// button that is not a DOM element. Null when the thing is not on screen.
function clientRect(r) {
  if (!r) return null;
  const c = canvas.getBoundingClientRect();
  const kx = c.width / canvas.width;
  const ky = c.height / canvas.height;
  return { left: c.left + r.x * kx, top: c.top + r.y * ky, width: r.w * kx, height: r.h * ky };
}

function handleCanvasPress(clientX, clientY, preventDefault = () => {}) {
  const r = canvas.getBoundingClientRect();
  const x = (clientX - r.left) * (canvas.width / r.width);
  const y = (clientY - r.top) * (canvas.height / r.height);

  // PRESS START means press anywhere. The jump pad still works, but nobody
  // hunts for a button on a title card or a results board — they tap the
  // picture. Same for the between-screens: every non-run screen whose only
  // interaction is "acknowledge and move on" takes a tap anywhere, which is
  // also why the pads are hidden on them.
  if (state.screen === 'title') {
    if (state.screenT <= TITLE_ARM_TICKS) return;
    preventDefault();
    // ── UNLOCK ON ANY INPUT, BUT SWALLOW NOTHING ─────────────────────────
    //
    // A browser will not release sound before a gesture inside the page, and
    // tapping a home-screen icon is a gesture on the OS, not on us. So every
    // input here tries the unlock — but it no longer EATS one to do it.
    //
    // It used to. There was a black TAP ANYWHERE card whose only job was to
    // collect that gesture, and when the client cut the card the swallow stayed
    // behind and quietly ate the first press of anything — including the first
    // press of the MUSIC box, which is now the control that exists to turn the
    // sound on. Caught by the harness: tap the box, and `wh_sound` was still
    // 'off'; tap it again and it finally flipped.
    //
    // Unlocking without returning is free. The gesture is already in hand.
    if (!audio.ready() && (soundEnabled() || sfxEnabled())) audio.unlock();

    // ── THE MUSIC BOX ────────────────────────────────────────────────────
    // Tested first of the three, because it is the smallest and the lowest and
    // a near miss on it should not launch a walkthrough run.
    //
    // THIS TAP IS THE GESTURE. A browser will not release sound without one,
    // and checking the box IS one — so unlock inside the handler, on the same
    // touch that sets the preference, and the theme comes up under the finger.
    // Nothing is swallowed and nothing is deferred; that is the whole point of
    // the control replacing the black card that used to ask for a bare tap.
    if (title.hitMusic(state.titleBox, x, y)) {
      // Stamp the press BEFORE anything that can throw or block, so the box
      // acknowledges the touch even if the audio path has a bad day.
      state.musicPressTick = state.tick;
      // ⚠️ TOGGLE FROM WHAT THE BOX SHOWS, NOT FROM WHAT IS STORED. They are
      // the same thing until the audio is gesture-blocked, and then they are
      // opposites: a returning player sees an UNCHECKED box (see the draw
      // call below) while wh_sound is still 'on', and toggling off the stored
      // value would turn the music OFF on the very press he made to turn it
      // on. Reading the drawn state keeps the control honest — a tap on an
      // unchecked box always ends with sound.
      const on = !musicIsLive();
      setSoundEnabled(on);
      audio.setMuted(!on);
      if (on && !audio.ready()) audio.unlock();
      // ⚠️ THE THEME NEEDS ITS OWN play() IN THIS HANDLER, NOT NEXT FRAME.
      // unlock() only resumes the WebAudio graph — which is why ambience and
      // the tap/confirm cues came through fine — but the title track is a
      // real <audio> element, and WebKit tracks a media element's gesture
      // unlock SEPARATELY from an AudioContext's. Leaving it to update()'s
      // per-frame `audio.music.play(cueForScreen())` meant the element's
      // first real play() call always landed one requestAnimationFrame after
      // the tap, outside the gesture, and got silently refused — heard as
      // "checking MUSIC starts the background noise but not the song."
      // Calling it here, inside the same synchronous tap, is what actually
      // counts as the gesture.
      if (on) audio.music.play(cueForScreen());
      state.introTapped = true;   // the audio has had its input either way
      press();
      return;
    }
    // THE WORD, not the half-screen it used to be. Client: "I want those
    // buttons isolated so only when I tap the button is OPTIONS. If I tap empty
    // space, that should actually turn the music on." Everything that is not
    // MUSIC or OPTIONS now falls through to START below — including the black
    // band, which is where most of those taps land.
    // OPTIONS opens the SHELF, not the board. Client: "under options —
    // leaderboard is there, instructions could also be found under the
    // options, the settings button should be found under the options, and
    // then back to the game should be filed under the options."
    if (title.hitOptions(state.titleBox, x, y)) {
      press();
      panel.open('menu', { from: () => clientRect(title.optionsRect(state.titleBox)) });
      return;
    }
    // ── STRAIGHT INTO THE CONTEST, FROM THE HOME PAGE ──────────────────────
    //
    // Client: "from that page, I want someone to be able to immediately enter
    // the contest." Before this, entering meant PRESS START and sitting
    // through the form on the way into a run, or OPTIONS -> LEADERBOARD ->
    // ENTER THE CONTEST. Three taps, behind a menu, for the one action the
    // whole build exists to drive.
    //
    // Somebody already in has nothing to fill in, so the same banner takes
    // them to the board instead — the rule everywhere else in this flow.
    // ⚠️ THE NEAR-MISS BAND, CHECKED BEFORE THE BANNER. Client: "I keep
    // entering the competition by accident when the button I'm trying to
    // press is start." A tap in the strip just above the bar does nothing at
    // all — it is not the bar, and it does not fall through to START either,
    // because falling through would reward a miss with the thing he was
    // aiming for and teach nothing. Doing nothing is what a miss should cost.
    if (title.deadZone(state.titleBox, x, y)) return;
    if (title.hitBanner(state.titleBox, x, y)) {
      press();
      panel.open(nothingToOffer() ? 'board' : 'form',
        { flow: 'title', from: () => clientRect(title.bannerRect(state.titleBox)) });
      return;
    }
    // ⚠️ THE RUN STARTS FROM PRESS START, AND ONLY FROM PRESS START. This
    // used to be a fall-through — every pixel that was not MUSIC, OPTIONS,
    // the dead band or the banner started a run, per the client's own
    // instruction of the time ("PRESS START means press anywhere"). He has
    // since reversed it from his phone: "I can still tap anywhere and start
    // the game. I thought we removed that." The card that was removed was
    // the black TAP ANYWHERE screen; the press-anywhere start had outlived
    // it. Now a tap on open art does NOTHING — except the audio unlock at
    // the top of this branch, which is free — and only his painted lettering
    // (with generous slop; see hitPrompt) commits to a run.
    //
    // AND IT ALWAYS CLEARS RELAY. Client: "the champagne relay is not going to
    // be there, that's like a dev/dashboard thing" — there is no button on this
    // screen for a player to opt into it any more, only `?relay=1` in the URL
    // or the dev hooks in core/relay.js, neither of which goes through this
    // handler. So a human tapping PRESS START, whatever the URL happened to
    // carry in, always gets a normal run. Nothing here can put a player into
    // the walkthrough build by accident.
    if (title.hitPrompt(state.titleBox, x, y)) {
      setRelay(false);
      commit();
      beginFromTitle();
    }
    return;
  }
  // ⚠️ A BUTTON, NOT ANYWHERE. This used to advance on a tap on any pixel, and
  // that is what the PM caught: it worked, so nobody pressed JUMP, and the
  // card said "press JUMP to continue" while the whole room tapped the screen.
  // A tap that lands off a button now does nothing, deliberately — on the
  // ending screen the button is his own painted PRESS START TO CONTINUE.
  //
  // ⚠️ `screenT > 20` STAYS, and it is not politeness. confirmPressed() is the
  // jump button, so without the arming delay the press that ends one screen
  // carries straight through into the next.
  // ⚠️ THE BOOT ERROR IS NOT A `state.screen`, SO IT NEEDS ITS OWN BRANCH AND
  // IT HAS TO BE FIRST. screenButtons are only walked for stageClear /
  // gameOver / complete below; during a failed boot the screen is still
  // 'loading', so without this the RETRY button draws and does nothing.
  if (bootError) {
    for (const b of screenButtons) {
      if (hit(b, x, y)) { press(); b.action(); preventDefault(); return; }
    }
    return;
  }
  if (state.screen === 'stageClear' || state.screen === 'gameOver'
      || state.screen === 'complete' || state.screen === 'creditsRoll') {
    if (state.screenT > 20) {
      for (const b of screenButtons) {
        if (hit(b, x, y)) { press(); b.action(); preventDefault(); return; }
      }
    }
    return;
  }
  if (state.screen === 'playing') {
    // Tap anywhere advances Will Hill's tutorial box, same "tap anywhere"
    // convention STAGE CLEAR/GAME KNOCKED use (see screenButtons above) —
    // and it takes over the whole screen while it is up, same as the pause
    // button does not work UNDER the panel. Without this a phone with no
    // physical JUMP key bound would have no way through the box at all; the
    // on-screen JUMP pad already reaches confirmPressed() every frame, this
    // is just the second route to the same advance.
    if (state.dialogue) { press(); advanceTutorialDialogue(); preventDefault(); return; }
    if (hit(hud.pauseRect, x, y)) { press(); pause(); preventDefault(); }
    return;
  }
  if (state.screen === 'paused') {
    for (const b of menuButtons) {
      if (hit(b, x, y)) { press(); b.action(); preventDefault(); return; }
    }
  }
}

canvas.addEventListener(CANVAS_PRESS_EVENT, (e) => {
  const p = pressPoint(e);
  handleCanvasPress(p.clientX, p.clientY, () => e.preventDefault());
}, { passive: false });

// Keyboard parity, and the convention players expect.
window.addEventListener('keydown', (e) => {
  // Do this inside the key gesture, before update() consumes the Start input.
  if (!e.repeat && !panel.isOpen && state.screen === 'title' &&
      state.screenT > TITLE_ARM_TICKS &&
      ['Space', 'ArrowUp', 'KeyW'].includes(e.code)) enableStartAudio();
  if (e.code === 'KeyP' || e.code === 'Escape') {
    state.screen === 'paused' ? resume() : pause();
  }
});

// Losing focus mid-run should pause rather than let the player walk into a
// pothole they can't see. That handles GAMEPLAY; it does nothing about
// SOUND — pause() only fires while state.screen === 'playing', and even
// then it just swaps to the 'paused' screen, which has its own music cue
// and keeps singing. audio.suspend()/resume() is the actual mute: it kills
// the whole graph regardless of which screen is up, so a minimized PWA or a
// backgrounded tab goes properly silent instead of leaking whatever was
// playing. See the note on suspend() in audio/audio.js.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
    audio.suspend();
  } else {
    audio.resume();
  }
});

// THE ATTRACT SCREEN. The game boots here rather than straight into stage
// one, which is what the client's painting is FOR — it carries the logo, the
// PRESS START and the HI SCORE line, and a game that skips past its own title
// card has thrown away its front door.
//
// The delay before it will accept a press is not politeness, it is a bug
// fix waiting to happen: `confirmPressed()` is the jump button, so without it
// the tap that ends a run's GAME KNOCKED screen carries straight through the
// title and into the next run.
const TITLE_ARM_TICKS = 24;
// How long the title card spends assembling itself after the front-door tap,
// with room for the two controls to fade up behind it. Kept a little longer
// than title.js's own INTRO_END so the last frames of that fade still get the
// assembling path rather than snapping to the finished menu mid-fade.
// Imported, never re-declared: title.js owns the assembly's length and this
// file used to keep a second copy of it that was 40 ticks short.
const INTRO_TICKS = TITLE_INTRO_TICKS;


function showTitle() {
  state.screen = 'title';
  state.introAt = 0;
  state.screenT = 0;
  audio.ambience(0);
}

// WHAT EACH BUTTON ON A BETWEEN-SCREEN DOES.
//
// One function per outcome rather than one function that re-derives the
// outcome from `state`. The old shape was a single advanceFromScreen() that
// branched on the screen AND on state.continues, which was fine while every
// screen offered exactly one thing — and stopped being fine the moment GAME
// KNOCKED offered two. A button now names its own action and nothing has to
// guess.

// STAGE CLEAR. Bank the distance, then either ride to the next neighbourhood
// or finish the run.
function nextStage() {
  state.distanceM += Math.max(0, (state.player.x - 3 * T) / T);
  if (state.stageIndex + 1 < STAGES.length) {
    state.rideFrom = STAGES[state.stageIndex].id;
    state.rideTo = state.stageIndex + 1;
    state.screen = 'riding';
    state.screenT = 0;
    // If the background load failed earlier, the ride is 2.5 seconds of
    // retry time before the gate at the end would have to hold.
    pumpLoads();
    return;
  }
  state.screen = 'complete';
  state.screenT = 0;
  // How many of his eight stat rows have already gotten their reveal chime
  // — see the tally() call in update() and the note on it in audio.js.
  state.endingRowsSounded = 0;
  state.finalLog = state.runLog.finish();
  recordRunStats(state.finalLog, state.score);
  // Banked on the device FIRST — a phone at a party is not always on a
  // network; either way the run happened and the player should be able to
  // see it.
  // ⚠️ BUT ONLY A REAL RUN. This was unconditional, and the dev doors leaked
  // onto the SHARE CARD through it: a `?relay=1` run doubles every bag with
  // the permanent aura, so a test walk through Buckhead banks a score no
  // legitimate run can match, and "your best on this device" then brags a
  // number the contest never saw and nobody can beat. Found in the MikeJone
  // scoring investigation. Same predicate as the submit gate below — the
  // door runs stay fully playable, they just leave no trace on any board,
  // local or remote.
  if (!isRelay() && startStageIndex() === 0) bankLocalRun(state.score);
  // ⚠️ DEV DOORS DO NOT REACH THE PRIZE BOARD. `?relay=1` strips the enemies
  // and the pit deaths, and `?stage=N` starts a run partway in — either one
  // makes a "finished run" the contest never saw. Both stay fully playable
  // (the client inspects backgrounds through them), but the submit is gated:
  // a run goes to the Worker only when it began at stage one with the full
  // game on. Found while reviewing an outside patch spec whose integrity
  // section assumed this gate existed; it did not — a relay bag-farm would
  // have landed on a board with a prize on it. The local bank above stays
  // unconditional: the device's own list is the player's business.
  if (!isRelay() && startStageIndex() === 0) lbSubmit(state.finalLog);
}

// GAME KNOCKED, with a continue to spend. Hearts come back full and the stage
// restarts from its beginning; the score carries, because the money was
// already earned and taking it back would make the continue worthless.
function getBackUp() {
  state.continues--;
  state.runLog.record('continue');
  // ⚠️ THE RUN THAT JUST SUBMITTED IS NOT THE RUN HE IS ABOUT TO FINISH.
  //
  // Death submits immediately, so by the time this line runs the Worker has
  // already recorded the score as it stood at the knockdown. Carrying the same
  // runId forward meant the FINISHED run — the one worth more — was refused as
  // a replay and thrown away: measured live at 18,300 recorded against 25,800
  // actually played. Renewing here makes the finished run its own submission,
  // and `supersedes` tells the Worker to drop the partial row so that stretch
  // of play is not counted twice.
  state.runLog.renew();
  state.hearts = 3;
  startStage(state.stageIndex);
}

// THE END OF A RUN, however it ended. The results open over the title rather
// than dropping straight to it — this is the one moment the player definitely
// cares what their score was worth, which makes it the only moment worth
// asking for a phone number.
//
// ⚠️ `flow: 'post'` — THE BOARD IS THE END OF THE JOURNEY HERE.
// Client: "die or win? Ending scene then Leaderboard and registration. If
// already registered, no registration offer, only leaderboard." So an
// unregistered player gets the sign-up card with the board behind it; a
// registered one goes straight to the board with their name on it. Either way
// BACK off that board closes out to the title in one tap rather than stepping
// sideways into OPTIONS — showTitle() has already run, so the title card is
// what the closing panel reveals.
function showResults() {
  panel.open(nothingToOffer() ? 'board' : 'form', { flow: 'post' });
}

// ── THE CREDITS ROLL ──────────────────────────────────────────────────────
//
// One door in: on demand from SETTINGS (panel.js's onShowCredits). It briefly
// also auto-played after every win, ahead of the results board — client,
// once that was already shipped and being tuned: "don't even worry about
// adding the credits to the end of the game... leave it where it is... you
// don't have to interrupt the flow." Ends back on the title either way,
// whether the roll finished on its own or was skipped (the confirmPressed()
// path in update() and the on-screen SKIP button below both call this same
// function, so they can't drift apart).
function showCredits() {
  state.screen = 'creditsRoll';
  state.screenT = 0;
}
function finishCredits() {
  showTitle();
}

function endRun() {
  showTitle();
  showResults();
}

// ── AND WHEN THERE IS AN ENDING, THE BOARD OPENS ON TOP OF IT ────────────
//
// Client: "die or win? Ending scene then Leaderboard and registration." On a
// knockdown there is no scene, so endRun() puts the title behind the board.
// On a WIN there is one, and it is the best thing in the game — so the board
// opens over the ending and the ending stays where it is. Dismissing it
// reveals his painting again with RESTART on it, which is what that button
// says and now what it does.
//
// ⚠️ IT IS THE SAME OVERLAY THE SIGN-UP CARD ALREADY IS. Nothing new was
// needed: panel.open with flow 'post' already lays the card over the board,
// and #panel has always drawn over whatever the canvas is showing. The only
// change is not calling showTitle() first.
//
// ⚠️ AND screenT STOPS WHILE IT IS UP. update() returns early when the panel
// is open, so the tally does not run on behind the board and the delay below
// is measured in ticks the player actually saw.
// The eight rows tally in 56; the rest is the hold. It was one beat (140)
// until the client asked for more: "slow the transition time down after
// completing the game so the scores and stats are on screen longer in the
// current flow." ~5.3s at 60fps before the board arrives on its own — a tap
// still brings it up sooner.
const RESULTS_AFTER = 320;

function restartRun() {
  commit();
  startRun();
}

// The buttons each screen offers, in order. First is the primary — it is what
// JUMP and Space press, and what the eye lands on.
//
// ⚠️ GAME KNOCKED OFFERS TWO THINGS NOW AND USED TO OFFER ONE. Pressing JUMP
// spent a continue with no way to decline, and the prompt had to carry the
// whole distinction in a line of text: "press JUMP to get back up in EAST
// ATLANTA VILLAGE" against "press JUMP to start a new run". A player who
// misread that line lost a run to it. Two buttons cannot be misread.
function buttonsFor(screen) {
  if (screen === 'stageClear') return [{ label: 'NEXT STAGE', action: nextStage }];
  if (screen === 'gameOver') {
    return state.continues > 0
      ? [{ label: 'GET BACK UP', action: getBackUp, tone: 'go' },
        { label: 'END RUN', action: endRun, tone: 'stop' }]
      // Out of continues, the client wants the exits named for where they go:
      // "Buttons should read MAIN MENU and a second button should read ENTER
      // THE CONTEST." SEE YOUR SCORE (endRun) is gone from this card — safe to
      // drop, because the death path already submitted the run to the Worker
      // and banked it locally before this screen ever drew; endRun only ever
      // navigated. MAIN MENU is the pause menu's own exit, same action shape
      // (goBack is just the sound-and-haptic pair, nothing panel-bound). ENTER
      // THE CONTEST opens what the title banner opens — the sign-up card, or
      // the board for a player already on it. No press() in either: the tap
      // handler plays it for every screenButton before calling the action.
      : [{ label: 'MAIN MENU', action: () => { goBack(); showTitle(); } },
        // Contest over: the same door, named for where it now goes.
        { label: contestIsOpen() ? 'ENTER THE CONTEST' : 'LEADERBOARD',
          action: () => panel.open(nothingToOffer() ? 'board' : 'form', {
            flow: 'title',
            // Grows out of the button that was tapped, back into it on close.
            from: () => clientRect(screenButtons.find((b) => b.label === 'ENTER THE CONTEST'
              || b.label === 'LEADERBOARD')),
          }) }];
  }
  // 'complete' is not here: its button is PAINTED, on his ending plate, and is
  // registered where that plate is drawn. Nothing of mine goes on that artwork.
  return [];
}

// JUMP and Space PRESS THE FIRST BUTTON. They do not decide anything of their
// own — that is the whole point. The previous version had the tap path and the
// key path both call a third function that branched on state, and its own
// comment said re-implementing the decision per path "is how the two drift
// apart"; routing both through the drawn buttons means there is only one
// decision and it is the one the player can see.
function advanceFromScreen() {
  const b = screenButtons[0];
  if (b) b.action();
  else showTitle();   // any screen with nothing to offer falls back to attract
}

// THE PADS BELONG TO THE RUN AND NOTHING ELSE.
//
// Not the boot, not the title card, not the MARTA ride between stages, not
// the results board — and not the pause menu either, which is not a playable
// stage and has its own buttons. The client's words: "we only wanna see the
// controls on our live stage that is playable at that time."
//
// This sets a POSITIVE class. It used to clear a negative one, which meant
// the pads were visible by default and had to be told to hide — and until the
// loop's first tick nothing had told them, so they flashed over the title card
// on every launch. There is now no state in which they appear unless the game
// has explicitly said the stage is live.
let padsShown = null;
function syncPads() {
  const want = state.screen === 'playing';
  if (want === padsShown) return;
  padsShown = want;
  document.body.classList.toggle('playing', want);
}


// ── WHICH SONG IS PLAYING, DERIVED FROM THE SCREEN ───────────────────────
//
// Stated declaratively and re-stated every frame rather than fired at each
// transition. `music.play()` on the cue already playing is a no-op, so this
// cannot double-trigger — and more importantly it cannot MISS a transition,
// which is the failure mode of hanging a play() call on every screen change:
// there are nine ways into `title` and the day somebody adds a tenth is the
// day the music stops.
//
// Slots are looked up in the tables from audio/music.js, never built by
// concatenating a stage index into a string. A typo there is a silent missing
// track, which is the hardest kind of audio bug to notice.
// DAY AND NIGHT CAN HAVE DIFFERENT MUSIC, and adding it costs one manifest
// line per cue rather than a change here. The client: "I definitely want
// different music for day versus night of each stage."
//
// A stage cue prefers `<slot>_day` / `<slot>_night` when the manifest has one
// and falls back to the shared `<slot>` when it does not — so today every
// stage plays one track in both halves, and the day EAV gets its own the
// moment `stage_01_day` exists. Nothing else has to know.
function todSlot(base) {
  if (!base) return null;
  const tod = state.level && state.level.stage && state.level.stage.tod;
  const specific = tod && `${base}_${tod}`;
  return specific && MANIFEST[specific] && MANIFEST[specific].src ? specific : base;
}

// ⚠️ ONE ANSWER TO "IS THE MUSIC ON", USED BY THE BOX AND BY THE TAP.
// The preference and the reality are the same thing until the platform is
// holding audio behind a gesture, and then they are OPPOSITES — which is the
// whole bug this exists for. Two call sites computing it separately is how
// the box and the toggle would drift back apart, so there is one.
// Named rather than inlined so a harness can read what the box was told:
// state.musicShown is written every frame the title is drawn.
function musicIsLive() {
  return soundEnabled() && audio.ready();
}

function cueForScreen() {
  const st = state;
  switch (st.screen) {
    case 'title':
    case 'loading':
      return 'title';
    case 'playing':
      return todSlot(STAGE_SLOTS[st.stageIndex]);
    case 'riding':
      // Named for the pair it bridges, so the map cue is the one the cue
      // sheet says it is regardless of which stage the ride starts from.
      return MAP_SLOTS[st.stageIndex] || null;
    case 'paused':
      return 'ui_pause';
    case 'complete':
      // ARRIVING AT THE SHOW. The one cue that plays start to finish.
      return 'credits';
    case 'creditsRoll':
      // The ROLL, not the results screen's own `credits` cue — client:
      // "the title intro Music should play" under the movie-style rolling
      // names. Two different things share the word "credits" here on
      // purpose: the music slot was named for the results screen years
      // before this screen existed. See render/credits.js.
      return 'title';
    case 'stageClear':
      // ── THE RIDE STARTS AT THE FINISH LINE, NOT AT THE NEXT TAP ─────────
      //
      // Client: "as soon as you cross the finish line on the stage I want the
      // map travel music to come in — instead of finishing the stage and
      // having to press jump, as soon as you cross the finish line the music
      // for the transition map should already start."
      //
      // This used to hold the stage's own track on the clear card, on the
      // reasoning that the card is a beat rather than a scene. His point is
      // better: the card is where the stage ENDS, so the journey should
      // already be under way behind it, and the player taps into a ride whose
      // music is running rather than triggering it.
      //
      // Returning the SAME cue `riding` will ask for means the tap changes
      // nothing at all in the audio — no restart, no cross-fade, no seam. The
      // track simply keeps playing across the screen change.
      //
      // ⚠️ THE LAST STAGE HAS NO MAP AFTER IT. MAP_SLOTS holds the three
      // BRIDGES (01_02, 02_03, 03_04), so on the final clear the lookup is
      // undefined — and what belongs there is the ENDING's cue, not the
      // stage's. This first held the stage track and let `complete` start the
      // credits at the tap; client, having heard it: "the music from the
      // ending scene should start sooner." Same principle as the maps, applied
      // to the last scene there is — the show the player is arriving at should
      // already be playing behind its clear card, and the tap into the results
      // changes nothing in the audio.
      return MAP_SLOTS[st.stageIndex] || 'credits';
    case 'gameOver':
      return null;
    default:
      return null;
  }
}

// Stretch the locomotion clips to the speed he is actually moving at. Both
// were authored for one speed, and with a walk gear and a run gear the same
// clip now has to cover a range — without this the feet skate whenever the
// two disagree.
function animatePlayer(player) {
  const sp = Math.abs(player.vx);
  let animScale = 1;
  if (player.anim === 'walk') animScale = WALK_SPEED / Math.max(sp, 0.8);
  else if (player.anim === 'run') animScale = RUN_SPEED / Math.max(sp, 0.8);
  advanceAnim(player, PLAYER_SPRITE.atlas, 4, Math.min(2.2, Math.max(0.55, animScale)));
}

function update() {
  state.tick++;
  // ⚠️ NO AUDIO ON THE LOADING SCREEN — this gate is about the NETWORK, not
  // the speaker. music.play() used to run from the very first frame, and
  // cueForScreen() maps 'loading' to the title cue, so title.mp3 (461 KB) was
  // fetched TWICE (decodeAudioData fetch + the element's own load) during the
  // boot download, racing the title art on the same connection — even with
  // MUSIC off, because play() has no mute check. The player hears nothing on
  // this screen either way; the only effect of playing "early" was a slower
  // load. The cue starts on the first frame of the title instead.
  if (state.screen === 'loading') {
    // THE RUN HOLD's other half (see startRun): the player tapped START
    // before REST landed, so the LOADING card is up and the loaders are
    // pumping. Release into the run the moment the art is in; if the flights
    // are FAILING repeatedly instead, trip the bootError latch — the red
    // card with RETRY — because a player must never be able to tell a dead
    // network from a slow one by waiting forever.
    if (state.pendingBootRun) {
      if (restLoad.done()) { state.pendingBootRun = false; startRun(); return; }
      if (restLoad.fails >= 3 && !bootError) {
        bootError = new Error('boot assets unreachable after retries');
        return;
      }
      pumpLoads();
    }
    return;
  }
  // The panel is modal. The art behind it keeps breathing — a frozen title
  // card under a dialog looks like a crash — but nothing the player presses
  // reaches the game while it is up, or a Space bar meant for the form would
  // also start a run.
  audio.music.play(cueForScreen());
  if (panel.isOpen) { audio.ambienceTick(); return; }
  // ON EVERY SCREEN, not just during play. This is the heartbeat that starts
  // the ambience once the audio context has actually woken up — it used to sit
  // below the between-screen early-returns, so a context that came up a beat
  // after the gesture had nothing to notice it until the next stage began.
  audio.ambienceTick();

  if (state.screen === 'title') {
    state.screenT++;
    if (state.screenT > TITLE_ARM_TICKS && confirmPressed()) {
      // Same as the tap path: try the unlock, swallow nothing. See there.
      if (!audio.ready() && (soundEnabled() || sfxEnabled())) audio.unlock();
      commit();
      // ⚠️ beginFromTitle, NOT startRun. This is the second START and it used
      // to be the hole in the gate — Space, or the JUMP pad on the title,
      // skipped the sign-up the tap path stops at.
      beginFromTitle();
    }
    return;
  }
  // Paused freezes the world but keeps drawing, so the menu sits over a
  // still frame of the run rather than a black screen.
  if (state.screen === 'paused') { state.screenT++; return; }

  // THE RIDE. Between stages he takes MARTA, because these are real places on
  // a real system and the route the stage order describes is one you could
  // actually make. See render/martamap.js.
  if (state.screen === 'riding') {
    state.screenT++;
    const rideTicks = rideTicksFor(state.rideFrom, STAGES[state.rideTo].id);
    if (state.screenT >= rideTicks) {
      // THE PLATFORM HOLD. The destination's art loads in the background
      // from the title onward (FIRST-LOAD DEFERRAL); a player who outruns
      // it — or whose load failed and is mid-retry — waits on the map screen
      // at full progress rather than entering a stage with no city behind
      // it. pumpLoads() is idempotent; held ticks just keep the retry warm.
      if (stageArtReady(state.rideTo) && images.martamap) {
        startStage(state.rideTo);
      } else {
        state.screenT = rideTicks;
        pumpLoads();
      }
    }
    return;
  }

  if (state.screen === 'stageClear' || state.screen === 'gameOver'
      || state.screen === 'complete') {
    state.screenT++;
    // ONE CHIME PER ROW, ON THE EXACT TICK render/ending.js's rowsShown()
    // says that row starts counting up — never on a timer of its own, so
    // the sound and the paint can never drift apart. A `while` rather than
    // an `if` in case a slow frame ever lets screenT cross two rows' reveal
    // ticks in one update (drops no chimes; plays them back to back).
    if (state.screen === 'complete') {
      const shown = endingRowsShown(state.screenT);
      while (state.endingRowsSounded < shown) {
        audio.tally(state.endingRowsSounded);
        state.endingRowsSounded++;
      }
    }
    // The board arrives on top of the ending on its own. Once per run; see
    // state.resultsShown in startRun().
    //
    // ⚠️ THE CREDITS ROLL IS NOT IN THIS CHAIN. It was, briefly — every win
    // routed through it before the board could open. Client, once the SKIP
    // button and the speed-up were already in flight: "don't even worry
    // about adding the credits to the end of the game. There's already a
    // menu option button to show the credits... leave it where it is...
    // you don't have to interrupt the flow." SETTINGS' CREDITS button
    // (panel.js's onShowCredits, showCredits() below) is the only door now.
    if (state.screen === 'complete' && !state.resultsShown
        && state.screenT > RESULTS_AFTER) {
      state.resultsShown = true;
      showResults();
      return;
    }
    if (state.screenT > 20 && confirmPressed()) { press(); advanceFromScreen(); }
    return;
  }

  // ── screen === 'creditsRoll' — see showCredits() and render/credits.js ──
  if (state.screen === 'creditsRoll') {
    state.screenT++;
    const scale = Math.max(0.6, Math.min(1.6, canvas.width / 430));
    const done = state.screenT > credits.ticksFor(scale);
    // A 30-tick guard, same idea as the screenButtons' own 20-tick arming
    // delay below — a key already held down when SETTINGS' CREDITS button
    // is pressed (confirmPressed() is the jump key, not the click itself)
    // shouldn't skip straight through the names before the roll has even
    // been on screen a beat.
    const skipped = state.screenT > 30 && confirmPressed();
    if (done || skipped) {
      if (skipped) press();
      finishCredits();
    }
    return;
  }

  // ── screen === 'playing' ──
  const level = state.level;
  const player = state.player;
  const now = Date.now();

  genAhead(level, camera.visibleRight() / T + GEN_LOOKAHEAD_COLS);

  // ── WILL HILL TEACHES THE GAME, AT THE START OF STAGE ONE ─────────────
  // Only until the lesson has been read through once, ever (howToSeen()) —
  // see world/tutorial.js and beginFromTitle() above. `state.dialogue`
  // truthy means the bubble is open and the world is frozen, exactly as it
  // is under the panel or on 'paused' (update()'s early returns above). He
  // stands still and the player taps through; then the run is theirs.
  //
  // ⚠️ NOT DURING CHAMPAGNE RELAY. `?relay=1` is the frictionless walkthrough
  // build the client inspects backgrounds with; a lesson in the way of it is
  // exactly the friction the flag exists to remove.
  if (state.stageIndex === 0 && !howToSeen() && !isRelay()) {
    // ⚠️ NEVER OPENED WHILE HE IS IN THE AIR. He spawns four rows above the
    // street and drops onto it, and the first cut opened the bubble on the
    // stage's very first tick — frozen mid-drop. Client, from his phone:
    // "Firstly, he's floating in the air." So he lands first, hands off.
    if (!state.dialogue && !player.onGround) {
      stepPlayer(player, NO_INPUT, level.map);
      camera.follow(player);
      animatePlayer(player);
      return;
    }
    if (!state.dialogue) {
      const id = nextTutorialTrigger(level, player, state.tutorialFired);
      if (id) state.dialogue = openTutorialDialogue(id);
    }
    const d = state.dialogue;
    if (d) {
      d.pageT++;
      // His take for this card, as the card opens. Asked again each tick
      // until it plays (the take may still be decoding on the very first
      // card — a first visit on cellular is exactly when this shows), but
      // only for the first 2.5 seconds: a line that arrives after the player
      // has read the card is worse than none. 150, not 90: skipping the
      // typing jumps pageT to the line's full length (94 on card one), which
      // used to close the window on a take that had simply not landed yet.
      const take = (TUTORIAL_VOICE[d.id] || [])[d.page];
      if (take && d.voiced !== d.page && d.pageT < 150
          && audio.voice('instructions', { line: take, force: true })) d.voiced = d.page;
      const down = confirmPressed();
      if (down && !d.wasDown) advanceTutorialDialogue();
      // ⚠️ AND TELL THE PLAYER, not just the bubble. stepPlayer() does not
      // run while the bubble is up, so its own last-held record stayed false —
      // and the JUMP that closed the last card read as a FRESH press on the
      // first live tick, so he jumped. Holding it here makes that press
      // belong to the bubble, as it did.
      player._lastJumpHeld = down;
      // advanceTutorialDialogue() can close the bubble on the same press that
      // reached this line — write to `d`, which is still this page's object.
      d.wasDown = down;
      // ⚠️ THE CAMERA KEEPS SETTLING WHILE HE TALKS. Freezing it froze it
      // wherever it was, including mid-settle on the stage's first ticks — a
      // frame no player otherwise sees. He is not moving, so this only
      // finishes a settle already under way.
      camera.follow(player);
      return;
    }
  }

  stepPlayer(player, input, level.map);

  // ── CHAMPAGNE RELAY ──────────────────────────────────────────────────
  // The walkthrough build. Three changes and no others — see core/relay.js.
  // The aura is topped up every tick rather than granted once, so it cannot
  // run out mid-stage however long he spends looking at a fence.
  if (isRelay()) {
    // ⚠️ TOP UP ONLY WHEN IT IS ABOUT TO LAPSE, not every tick.
    //
    // Re-granting the full window on every frame pins the remaining time at
    // its maximum, and the grow ramp is driven by how much has ELAPSED — so
    // `since` never left zero and the walkthrough build never showed the
    // transformation at all. Will Hill stayed his normal size for the whole
    // board with a full aura around him, which is the one combination that
    // looks like a bug. Found by screenshotting the bags in relay and noticing
    // that neither they NOR he had grown.
    //
    // A single 1.2s-from-lapse top-up lets the ramp run to its settled +30%
    // and hold there. The cost is that the Mario stutter replays on each
    // renewal, roughly every eight seconds — a tic, in a build whose whole
    // purpose is standing still and looking at scenery.
    if (player.invulnerableUntil - now < 1200) {
      grantInvulnerability(player, now, CHAMPAGNE_SECONDS);
    }
    // Remember the last ground he actually stood on. Catching a fall by
    // snapping him back to standing height at his CURRENT x would drop him
    // straight back down the same hole; putting him where he took off from
    // sets him on the lip of it, which is what "not subject to the platform
    // gaps" has to mean if he is going to keep walking.
    if (player.onGround) { state.safeX = player.x; state.safeY = player.y; }
  }
  if (player.y > FALL_DEATH_Y) {
    if (isRelay() && state.safeX !== undefined) {
      player.x = state.safeX;
      player.y = state.safeY;
      player.vx = 0;
      player.vy = 0;
    } else {
      player.dead = true;
      player.deathCause = 'fall';
    }
  }

  // ⚠️ THE CHAIN BREAKS ON THE GROUND — AND THIS LINE LIVED INSIDE
  // `if (isRelay())` FOR ONE COMMIT, WHICH IS WHY combo.mjs EXISTS.
  // The relay block a few lines up ends with an onGround test of its own, and
  // putting this beside it read perfectly and shipped a combo that never
  // reset in the actual game — only in the dev flag nobody plays. It counted
  // up all run and every check but one went green. The harness caught it.
  //
  // It sits BEFORE the enemy loop deliberately, and that is safe: a stomp
  // requires !player.onGround and leaves him rising at vy -10.5, so he can
  // never be on the ground in the same frame he stomps, and this can never
  // zero a chain it is part of. Written as an assignment rather than a
  // transition check because standing still should hold it at zero.
  if (player.onGround) state.combo = 0;

  // enemies: patrol/defeat-timer update, then collision resolution
  for (let i = level.enemies.length - 1; i >= 0; i--) {
    const e = level.enemies[i];
    const gone = updateEnemy(e, level.map);
    if (gone) {
      level.enemies.splice(i, 1);
      continue;
    }
    const result = resolveEnemyCollision(e, player, now);
    if (result === 'stomp') {
      audio.play('punch');
      say('jump-on-ninja', { chance: 0.35, gapMs: 7000 });
      state.score += 50; // matches SCORE_RULES.stomp in cloudflare/leaderboard-worker.js
      state.runLog.record('stomp');
      haptics.stomp();   // Android; iOS has no in-run haptic and never will
      // ── CHAIN ────────────────────────────────────────────────────────
      // The mechanic this counts was ALREADY HERE and nobody was reading
      // it: resolveEnemyCollision pogos him off a stomp at vy -10.5 and
      // hands back an air jump. That bounce alone carries 258px at run
      // speed (2*10.5/0.52 = 40 ticks x 6.4), and the generator's
      // MIN_ENEMY_SPACING_COLS is 8 columns = 256px. So a chain clears the
      // tightest spacing in the game by two pixels BEFORE the free air jump
      // is spent. Measured, not hoped at — tools/harness/combo.mjs walks it.
      // That is the whole reason the rule below is "without landing" rather
      // than a forgiving timer: the jump arc already makes it exactly, and
      // barely, possible, which is what a combo should be.
      state.combo += 1;
      if (state.combo > state.comboBest) {
        state.comboBest = state.combo;
        // ⚠️ LOGGED ON EACH NEW BEST, NOT ONCE AT THE END. A run can finish
        // at a death, at a continue that renews the run id, or at the last
        // stage clear, and an end-of-run hook would have to be right on all
        // three — the continue path already cost this contest a real score
        // once by being missed. Recording the new high as it happens is
        // correct on every path with no hook at all, costs at most
        // (best - 1) events, and the Worker takes MAX of what it finds.
        if (state.comboBest >= 2) state.runLog.record('combo', { n: state.comboBest });
        audio.combo(state.combo);
      }
    } else if (result === 'contact') {
      haptics.hurt();
      say('hit-by-ninja', { gapMs: 3000 });
      // AN ENEMY KNOCKS THE MONEY OUT OF YOU. Deliberately different from a
      // pothole, which only trips you: a pothole is the street, an enemy robs
      // you. It also self-sequences into the three-touch rule without any
      // hit counter — the first touch is the only one you still have money
      // for, so touch one costs the cash and a heart, touch two a heart,
      // touch three kills you.
      //
      // SONIC'S RINGS — BUT ONLY THE POCKET. This was "ALL of it comes out",
      // and the client overruled it after his tester's five-stage run ended
      // at $950 off one late hit: "banking at each finish line, robbery only
      // risks the current stage's pocket." Money that crossed a finish line
      // is banked (see the stage-clear handler); what scatters here is only
      // what was picked up since. A full pocket is still worth being scared
      // of, and the three-touch escalation still stands on top: touch one
      // empties the pocket and costs a heart, touch two a heart, touch three
      // kills.
      //
      // Sonic does not spawn one sprite per ring either; it loses every ring
      // and draws a bounded burst of them. Same here. MAX_SCATTER sprites go
      // out, each carrying an equal share of the whole loss, so recovering
      // them returns the money in proportion and the frame cost is fixed no
      // matter how rich the run is.
      const MAX_SCATTER = 24;
      const lost = Math.floor(Math.max(0, state.score - (state.banked || 0)) / BAG_VALUE);
      if (lost > 0) {
        const n = Math.min(MAX_SCATTER, lost);
        // WHOLE BAGS PER SPRITE, remainder handed to the first few. A flat
        // round() drifts: 50 bags across 24 sprites rounds to 208 each, which
        // hands back 4992 of 5000 and leaves the Worker's recomputed score
        // 200 adrift from the screen. Integer division plus remainder is
        // exact, and it keeps every sprite worth a whole number of `bag`
        // events, which is the only way the two logs can agree at all.
        const per = Math.floor(lost / n);
        const extra = lost % n;
        const away = player.x < e.x ? -1 : 1;
        for (let i = 0; i < n; i++) {
          const worth = (per + (i < extra ? 1 : 0)) * BAG_VALUE;
          // A fan, alternating either side of the arc the way a ring burst
          // does, rather than a single spray in one direction.
          const t = n === 1 ? 0 : (i / (n - 1)) - 0.5;
          const side = i % 2 === 0 ? 1 : -1;
          const speed = 2.2 + Math.abs(t) * 3.4;
          level.bags.push(createDroppedBag(
            player.x + player.w * 0.5, player.y + player.h * 0.35,
            away * speed * 0.5 + side * t * 5.0,
            -5.4 - Math.abs(t) * 4.0 - Math.random() * 1.6, now, worth,
          ));
        }
        // ONE EVENT PER BAG, not per sprite. The server recomputes the score
        // from this log at -100 a bagLost (SCORE_RULES in the Worker), so if
        // the log counted the 24 sprites instead of the bags they stand for,
        // a big loss would score as a small one and the contest board would
        // disagree with the screen.
        for (let i = 0; i < lost; i++) state.runLog.record('bagLost');
        state.score -= lost * BAG_VALUE;
      }
    }
  }

  // money bags
  // Knocked-loose bags arc out, bounce once or twice and settle. Only the
  // dropped ones move; the placed ones stay exactly where the generator put
  // them.
  for (const bag of level.bags) {
    if (!bag.dropped || bag.got || bag.settled) continue;
    bag.vy += 0.42;
    bag.x += bag.vx;
    bag.y += bag.vy;
    const rest = FLOOR_R * T - bag.h;
    if (bag.y >= rest) {
      bag.y = rest;
      bag.vx *= 0.62;
      bag.vy = -bag.vy * 0.34;
      if (Math.abs(bag.vy) < 1.2) { bag.vy = 0; bag.vx = 0; bag.settled = true; }
    }
  }

  for (const bag of level.bags) {
    if (overlapsPlayer(bag, player, now)) {
      bag.got = true;
      audio.play('coin');
      // DOUBLE WHILE THE CHAMPAGNE IS LIT. isChampagne, NOT isInvulnerable —
      // the latter is also true during the i-frames from taking a hit, and
      // paying a bonus for getting hit rewards the thing the game is asking
      // you to avoid.
      const lit = isChampagne(player, now);
      state.score += bag.value * (lit ? CHAMPAGNE_MULT : 1);
      // Mirror of the loss above: a scattered bag can be worth several bags,
      // so it logs several events. Keeps the Worker's recomputed score
      // identical to the one on screen — which is why a boosted bag logs its
      // OWN event name rather than just logging `bag` twice. Two `bag`s and
      // one boosted bag are the same number and a different run, and the
      // Worker has to be able to tell them apart.
      const units = Math.max(1, Math.round(bag.value / BAG_VALUE));
      for (let i = 0; i < units; i++) state.runLog.record(lit ? 'bagx2' : 'bag');
    }
  }

  // champagne bottles
  for (const bottle of level.champagnes) {
    if (overlapsPlayer(bottle, player, now)) {
      bottle.got = true;
      audio.play('glisten');
      audio.powerUp();
      say('power-ups', { force: true });
      grantInvulnerability(player, now, CHAMPAGNE_SECONDS);
      state.runLog.record('champagne');
      haptics.pickup();
    }
  }

  // POWER DOWN, on the tick the champagne actually runs out. Watched here
  // rather than scheduled at pickup because the timer is a timestamp the
  // player can outlive in several ways — finishing the stage, dying, taking
  // the continue — and a sound scheduled 9 seconds ahead would fire over the
  // MARTA map or the results board. This only speaks when he was powered on
  // the previous tick and is not now.
  const poweredNow = player.invulnerableUntil > now;
  if (state.wasPowered && !poweredNow && !player.dead) audio.powerDown();
  state.wasPowered = poweredNow;

  // POTHOLES. Not an overlap test. A pothole is sunk INTO the road surface —
  // its box starts a pixel below the walking plane — and the player's feet
  // rest exactly on that plane, so `player.y + player.h > hz.y` was never
  // true and the hazard could never fire. They were decoration you could
  // stand on.
  //
  // What actually matters is whether a foot is over the hole while you are on
  // the road, so that is what is tested: on the ground, and the middle of the
  // body horizontally inside the pothole's span. Jump it and you clear it.
  for (const hz of level.obstacles) {
    if (!player.onGround) continue;
    const foot = player.x + player.w * 0.5;
    if (foot > hz.x && foot < hz.x + hz.w) {
      if (trip(player, now)) { state.runLog.record('pothole'); haptics.hurt(); }
    }
  }

  camera.follow(player);
  animatePlayer(player);
  for (const e of level.enemies) advanceAnim(e, ENEMY_SPRITES[e.variant].atlas);

  state.hearts = player.hearts;

  if (player.dead) {
    // THE KNOCKDOWN. He is not dead — he got jumped and robbed. Only fires
    // when an ENEMY put him down; a hole or a pothole goes straight to the
    // fade, because there is nobody standing there to do it. Short on
    // purpose, ~1.6s. See entities/stompout.js.
    if (player.deathCause === 'enemy') {
      // HE HAS TO LAND FIRST. Taken down in mid-air he used to hang there —
      // stepPlayer stops running the moment he is dead, so nothing applied
      // gravity — while the beat below started regardless and three men
      // gathered on the pavement to stomp an empty patch of road under him.
      // Nobody is stomped in the air, so nothing begins until he is down.
      if (!player.onGround) {
        // WHICH CLIP DEPENDS ON THE DROP, and `fall` is usually the wrong one.
        // That clip is the MANHOLE — arms up, legs kicking, tumbling, authored
        // to read as final (see stepPlayer's note on it). Coming off a
        // mistimed jump at an enemy is not that: he got clipped and is
        // dropping a metre onto the pavement, so `knockback` is the honest
        // read and it is what the sheet has that clip for.
        //
        // Keyed on speed rather than on a measured height because speed IS
        // the drop — he has to have been falling a while to build it. 10.6
        // units/tick is about 108 units of fall, a metre and a bit, which is
        // further than any failed stomp and about where a tumble stops
        // looking overdone.
        player.anim = player.vy > 10.6 ? 'fall' : 'knockback';
        stepKnockedDown(player, level.map);
        return;
      }
      if (state.stompT === undefined) {
        state.stompT = 0;
        state.stompers = beginStompOut(player, level.enemies);
        state.dust = [];
      }
      player.anim = 'knockdown';
      player.vx = 0;
      // CLEAR THE I-FRAMES, or he is invisible for the whole beat.
      //
      // drawPlayer flickers the sprite while `inv` is counting down, and the
      // countdown lives in stepPlayer — which stops being called the moment
      // he is dead. So `inv` freezes at whatever it was, and 75 happens to
      // land on an OFF frame of the flicker: three men stomping a bare patch
      // of pavement, for 98 ticks, every single time, because a knockdown is
      // always preceded by the hit that caused it. Invulnerability means
      // nothing to a man already on the ground; zero it and he stays drawn.
      player.inv = 0;
      const done = stepStompOut(state.stompT++, player, state.stompers, state.dust);
      for (const e of state.stompers) advanceAnim(e, ENEMY_SPRITES[e.variant].atlas);
      if (!done) return;
    }
    // A POTHOLE OR A LAST-HEART HIT ALSO DROPS HIM. Same reason: nothing is
    // applying gravity to a dead player, and a body that stops in mid-air on
    // the way to the fade reads as the game hanging. A fall down a hole is the
    // exception — falling IS the death, and main's FALL_DEATH_Y already owns
    // it — so that one goes straight through.
    if (player.deathCause !== 'fall' && !player.onGround) {
      player.anim = player.vy > 10.6 ? 'fall' : 'knockback';
      stepKnockedDown(player, level.map);
      return;
    }
    state.screen = 'gameOver';
    state.screenT = 0;
    say('loss', { force: true });
    // ⚠️ RECORDED BEFORE finish(), or it is not in the log that gets sent.
    //
    // Client: "can we count stats like how many deaths throughout the entire
    // time of you playing, how many kills." Kills were already in the log as
    // `stomp`; a death was not in it at all — the run simply stopped, so
    // neither the device nor the dashboard could ever count one.
    //
    // The cause rides in the type rather than a second field, because the
    // whole log is `{t, type}` pairs and the Worker scores it with
    // `SCORE_RULES[ev.type] || 0` — an unknown type is worth zero, so new
    // event names are score-neutral by construction and cannot inflate a
    // contest run. player.deathCause is set in three places: 'enemy' and
    // 'pothole' in entities/player.js, 'fall' here at FALL_DEATH_Y.
    state.runLog.record(`death_${player.deathCause || 'enemy'}`);
    haptics.knockout();
    const log = state.runLog.finish();
    recordRunStats(log, state.score);
    // ⚠️ SAME GATE AS THE COMPLETE PATH. The dev doors (relay, ?stage=N)
    // must not reach the prize board from EITHER exit — this line used to be
    // unconditional, so a ?stage=4 run that DIED still submitted while the
    // completion path was gated. relayboard.mjs grades the death exit too.
    if (!isRelay() && startStageIndex() === 0) lbSubmit(log);
    // Banked locally too, exactly like the complete path. A knocked-down run
    // already SUBMITS to the contest (the line above), but it never reached
    // wh_local_runs — so "your best on this device" and the share card lied
    // for the most common way a run actually ends. bankLocalRun ignores
    // score 0, so dying broke on the first stage stays unrecorded.
    // ⚠️ Same dev-door gate as the submit and the complete path's bank — a
    // relay/staged death must not leave a doubled ghost on the share card.
    if (!isRelay() && startStageIndex() === 0) bankLocalRun(state.score);
    return;
  }

  // ── FETCH THE RIDE'S MUSIC BEFORE HE GETS THERE ────────────────────────
  //
  // Client: "I feel like the map music doesn't start soon enough… as soon as
  // the user crosses to the finish, the train map music starts immediately."
  //
  // The cue is already asked for on the crossing frame — see cueForScreen's
  // `stageClear` case, which was built to his earlier note. The lateness is
  // underneath that: music elements are created `preload = 'none'` so ten
  // cues do not download at boot, which makes the finish line the moment the
  // map track begins its FETCH. Warming it in advance is the only fix that
  // touches the actual cause; moving the trigger earlier cannot help a file
  // that is not in memory yet.
  //
  // At 55% rather than at stage start: by then the stage's own track has long
  // since buffered, so the two are not competing for a phone's uplink, and
  // there is still a good half-minute of running left to fetch under a
  // megabyte. Guarded by a flag on state so it fires once per stage, not
  // sixty times a second.
  if (!state.mapWarmed && player.x >= finishLineX(level) * 0.55) {
    state.mapWarmed = true;
    const next = MAP_SLOTS[state.stageIndex];
    if (next) audio.music.warm(next);
  }

  if (player.x >= finishLineX(level)) {
    // How far people actually get is the one question the log could not
    // answer — a run that ends on stage two and a run that ends on stage four
    // looked identical in it. One event per stage cleared makes the drop-off
    // countable, on the device and in the dashboard both. Score-neutral, same
    // as the death events.
    state.runLog.record(`stage_clear_${state.stageIndex + 1}`);
    // ── THE FINISH LINE IS THE BANK ────────────────────────────────────
    // Client: "banking at each finish line." Everything in hand locks in
    // here; the knockdown below can only scatter what is picked up after
    // this moment. No event is recorded for it — the Worker's recompute is
    // pure event arithmetic and the client simply emits fewer bagLost
    // events after a capped knockdown, so both sides stay in step with no
    // worker change and no redeploy.
    state.banked = state.score;
    state.screen = 'stageClear';
    state.screenT = 0;
    say('stage-clear', { force: true });
  }
}

// Pause menu. Buttons are laid out and registered every frame so they stay
// correct through rotation and resize — a menu whose hitboxes are computed
// once goes wrong the first time someone turns their phone.
// ONE BUTTON, DRAWN ONCE. The pause menu and the between-screens have to look
// identical or they read as two different systems, and two copies of the same
// twelve lines is how they stop being identical.
// Colour-coded plates. Client: "When you die, the navigation button should be
// color-coded. End run should be red. Get back up should be yellow or green."
// Green, not yellow: yellow is already the gold every OTHER plate wears, so it
// would not read as coded. Everything without a tone keeps the gold.
const PLATE_TONES = {
  gold: { fill: 'rgba(20,16,30,0.92)', edge: 'rgba(255,214,110,0.6)', ink: '#ffd66e' },
  go: { fill: 'rgba(14,52,26,0.94)', edge: 'rgba(96,222,128,0.85)', ink: '#8ff0a4' },
  stop: { fill: 'rgba(64,12,16,0.94)', edge: 'rgba(240,84,84,0.85)', ink: '#ff8a8a' },
};
function drawButtonPlate(x, y, w, h, label, size = 17, tone = 'gold') {
  const t = PLATE_TONES[tone] || PLATE_TONES.gold;
  ctx.fillStyle = t.fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = t.edge;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = t.ink;
  ctx.font = `700 ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2);
  ctx.textBaseline = 'alphabetic';
}

function drawPauseMenu(stage) {
  menuButtons.length = 0;

  ctx.save();
  ctx.fillStyle = 'rgba(6,3,12,0.80)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cx = canvas.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd66e';
  ctx.font = '700 30px sans-serif';
  ctx.fillText('PAUSED', cx, canvas.height * 0.26);

  ctx.font = '600 14px sans-serif';
  ctx.fillStyle = 'rgba(232,217,160,0.9)';
  ctx.fillText(stage.name.toUpperCase(), cx, canvas.height * 0.26 + 26);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(`$${state.score.toLocaleString()}  ·  ${state.hearts}/${state.player.maxHearts} hearts`,
    cx, canvas.height * 0.26 + 48);

  // ── WHAT IS ON THIS MENU, AND WHY RESTART CAME BACK ──────────────────
  //
  // This was RESUME only for a while: RESTART STAGE and RESTART RUN were
  // here, the client had them removed outright, and the contest reasoning
  // agreed with him — the leaderboard scores a RUN (see the replay log and
  // cloudflare/leaderboard-worker.js), so a free restart would let anyone
  // reroll a bad start over and over without it ever showing in the log.
  //
  // He has since asked for it back, in his own words, "a restart button on
  // pause styled like Resume", along with a way out to the main menu. Both
  // are in, and the contest argument above does NOT actually stand against
  // them: MAIN MENU -> PRESS START already starts a fresh run from stage
  // one, so RESTART is a shortcut for something the player can do anyway in
  // two taps. It abandons the run rather than scoring it; nothing
  // unfinished is ever submitted. What would genuinely break the contest is
  // a restart that KEPT the score, and neither of these does.
  //
  // Both are the same shape as RESUME — his instruction — so the menu reads
  // as one stack of choices rather than a main action with afterthoughts.
  const items = [
    { label: 'RESUME', action: resume },
    { label: 'RESTART', action: () => { commit(); startRun(); } },
    { label: 'MAIN MENU', action: () => { goBack(); showTitle(); } },
  ];

  // The two switches, as CHECKBOXES and with no slider — his call, and the
  // right one for a phone: a slider is a drag target on a screen where every
  // other control is a tap, and nobody balances a mix mid-run. They are the
  // same two settings the OPTIONS panel shows, read and written through the
  // same helpers, so the two screens can never disagree.
  const toggles = [
    { label: 'MUSIC', on: soundEnabled(),
      set: (v) => { setSoundEnabled(v); audio.setMuted(!v); if (v) audio.unlock(); } },
    { label: 'SOUND EFFECTS', on: sfxEnabled(),
      set: (v) => { setSfxEnabled(v); audio.setSfxMuted(!v); } },
  ];

  const bw = Math.min(300, canvas.width * 0.72);
  const bh = 52;
  const gap = 14;
  let by = canvas.height * 0.44;

  for (const it of items) {
    const bx = cx - bw / 2;
    drawButtonPlate(bx, by, bw, bh, it.label);
    menuButtons.push({ x: bx, y: by, w: bw, h: bh, action: it.action, label: it.label });
    by += bh + gap;
  }

  // The switches sit under the buttons, narrower and quieter, so they read as
  // settings rather than as two more things to press on the way out.
  by += 4;
  for (const t of toggles) {
    const rowW = bw;
    const rowH = 40;
    const bx = cx - rowW / 2;
    const boxSz = 22;
    const boxX = bx + rowW - boxSz - 10;
    const boxY = by + (rowH - boxSz) / 2;

    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.font = '700 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.label, bx + 10, by + rowH / 2);
    ctx.textAlign = 'center';

    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxSz, boxSz, 4);
    else ctx.rect(boxX, boxY, boxSz, boxSz);
    ctx.fillStyle = t.on ? 'rgba(255,214,110,0.92)' : 'rgba(10,8,16,0.68)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = t.on ? 'rgba(255,236,190,0.95)' : 'rgba(226,214,236,0.55)';
    ctx.stroke();
    if (t.on) {
      // Drawn, not typed, so it lands on the pixel grid — same tick the
      // title card's MUSIC box uses.
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(18,12,6,0.95)';
      ctx.lineWidth = Math.max(2, boxSz * 0.16);
      ctx.lineCap = 'round';
      ctx.moveTo(boxX + boxSz * 0.24, boxY + boxSz * 0.52);
      ctx.lineTo(boxX + boxSz * 0.44, boxY + boxSz * 0.72);
      ctx.lineTo(boxX + boxSz * 0.78, boxY + boxSz * 0.30);
      ctx.stroke();
    }
    ctx.textBaseline = 'alphabetic';

    // The WHOLE ROW is the target, not the 22px box — the box is the
    // indicator, and a thumb should not have to find it.
    menuButtons.push({ x: bx, y: by, w: rowW, h: rowH,
      action: () => t.set(!t.on), label: t.label });
    by += rowH + 6;
  }

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '600 12px sans-serif';
  ctx.fillText('tap a button  ·  P or ESC to resume', cx, by + 14);
  ctx.restore();
}

// The card, and under it whatever this screen actually lets you do.
//
// ⚠️ THE BUTTONS ARE THE ONLY RECORD OF WHAT A SCREEN DOES. advanceFromScreen()
// presses the first one rather than re-deciding for itself, so the keyboard and
// the thumb cannot drift apart — which is the failure the old version's own
// comment warned about and then invited, by having two code paths agree on a
// third function.
// RETRY, AND WHY IT CACHE-BUSTS THE DOCUMENT RATHER THAN JUST RELOADING.
//
// The failure this button exists for is usually not a flaky connection — it is
// a STALE index.html naming a bundle that no longer exists. GitHub Pages
// serves the document `max-age=600` and an installed PWA can hold it far
// longer, so a plain location.reload() re-reads the same cached document and
// asks for the same dead URL again: the button would look broken while doing
// exactly what it was told.
//
// The BACKDROPS / DEPLOY chat fixed the publishing side of this trap
// (tools/deploy_union.py keeps recent generations' assets alive so the old
// document still resolves). This is the client side of the same trap, for
// anyone already holding a document from before that landed.
function retryBoot() {
  try {
    const u = new URL(window.location.href);
    u.searchParams.set('r', String(Date.now()));
    window.location.replace(u.toString());
  } catch (_e) {
    window.location.reload();
  }
}

// Greedy word-wrap against the CURRENTLY SET font — caller sets ctx.font
// before calling, same contract martamap.js's own wrapper uses.
function wrapText(text, maxWidth, measure = (s) => ctx.measureText(s).width) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (line && measure(test) > maxWidth) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// WILL HILL'S TEXT BUBBLE — a pixel-art bubble off his head.
//
// Scoon's drawing (Will Hill's management) put a bubble up and to the right of
// his head. The client then pointed at Dan the Man's cutscene bubbles as the
// standard, after a smooth vector cloud was rejected outright: "that bubble
// shit is tacky... Don't even look like a bubble... It's no border to it."
// Dan the Man's sheet has two kinds, and both are built here, in this game's
// own pixels (not Halfbrick's sprites):
//   'speech'   white fill, a crisp dark pixel outline, rounded pixel corners,
//              a stepped pixel tail pointing down at the speaker
//   'thought'  the same body with a scalloped pixel edge, and a trail of small
//              pixel circles down to his head instead of a tail
//
// Drawn at ART resolution into a small offscreen canvas and scaled up by
// BUBBLE_PX with smoothing off, so every edge lands on the same hard pixel
// grid as the sprites rather than being an anti-aliased curve. Cached per
// shape — a page is the same size from its first letter to its last.
const BUBBLE_PX = 2;
const BUBBLE_INK = '#1b1a2a';
const BUBBLE_FILL = '#ffffff';
const BUBBLE_SHADE = '#cdd6e4';
let bubbleStyle = 'speech';
const bubbleCache = new Map();

function bubbleSprite(wA, hA, style, tailX) {
  const key = `${style}|${wA}|${hA}|${tailX}`;
  const hit = bubbleCache.get(key);
  if (hit) return hit;
  const bump = style === 'thought' ? 2 : 0;           // scallops stand this far proud
  const tailH = style === 'speech' ? 5 : 0;
  const cv = document.createElement('canvas');
  cv.width = wA + bump * 2;
  cv.height = hA + bump * 2 + tailH;
  const g = cv.getContext('2d');
  const px = (x, y, c) => { g.fillStyle = c; g.fillRect(x + bump, y + bump, 1, 1); };
  const run = (x0, x1, y, c) => { g.fillStyle = c; g.fillRect(x0 + bump, y + bump, x1 - x0 + 1, 1); };

  // Body: a rounded pixel rectangle — two-pixel corners, one-pixel outline.
  run(2, wA - 3, 0, BUBBLE_INK);
  px(1, 1, BUBBLE_INK); px(wA - 2, 1, BUBBLE_INK); run(2, wA - 3, 1, BUBBLE_FILL);
  for (let y = 2; y <= hA - 3; y++) {
    px(0, y, BUBBLE_INK); px(wA - 1, y, BUBBLE_INK); run(1, wA - 2, y, BUBBLE_FILL);
  }
  px(1, hA - 2, BUBBLE_INK); px(wA - 2, hA - 2, BUBBLE_INK); run(2, wA - 3, hA - 2, BUBBLE_SHADE);
  run(2, wA - 3, hA - 1, BUBBLE_INK);
  // The inner shade row under the fill, as on the reference bubbles.
  run(1, wA - 2, hA - 3, BUBBLE_SHADE);

  if (style === 'thought') {
    // Scallops: a 5-pixel bump every 6 pixels on all four edges, each with
    // its own outline, so the edge reads as a cloud and not a box.
    const bumpH = (x) => {                 // top & bottom
      run(x + 1, x + 3, -2, BUBBLE_INK);
      px(x, -1, BUBBLE_INK); run(x + 1, x + 3, -1, BUBBLE_FILL); px(x + 4, -1, BUBBLE_INK);
      run(x + 1, x + 3, 0, BUBBLE_FILL);
      run(x + 1, x + 3, hA + 1, BUBBLE_INK);
      px(x, hA, BUBBLE_INK); run(x + 1, x + 3, hA, BUBBLE_SHADE); px(x + 4, hA, BUBBLE_INK);
      run(x + 1, x + 3, hA - 1, BUBBLE_SHADE);
    };
    for (let x = 3; x + 4 <= wA - 4; x += 6) bumpH(x);
    const bumpV = (y) => {                 // left & right
      g.fillStyle = BUBBLE_INK;
      g.fillRect(bump - 2, y + 1 + bump, 1, 3); g.fillRect(wA + 1 + bump, y + 1 + bump, 1, 3);
      px(-1, y, BUBBLE_INK); px(wA, y, BUBBLE_INK);
      px(-1, y + 4, BUBBLE_INK); px(wA, y + 4, BUBBLE_INK);
      g.fillStyle = BUBBLE_FILL;
      g.fillRect(bump - 1, y + 1 + bump, 2, 3); g.fillRect(wA - 1 + bump, y + 1 + bump, 2, 3);
    };
    for (let y = 3; y + 4 <= hA - 5; y += 6) bumpV(y);
  } else {
    // The tail: a stepped right-angle wedge dropping from the bottom edge,
    // vertical on its left like the reference, pointing down at his head.
    const tx = tailX;
    run(tx + 1, tx + 5, hA - 1, BUBBLE_SHADE);
    run(tx + 1, tx + 5, hA - 2, BUBBLE_SHADE);
    px(tx, hA, BUBBLE_INK); run(tx + 1, tx + 4, hA, BUBBLE_FILL); px(tx + 5, hA, BUBBLE_INK);
    px(tx, hA + 1, BUBBLE_INK); run(tx + 1, tx + 3, hA + 1, BUBBLE_FILL); px(tx + 4, hA + 1, BUBBLE_INK);
    px(tx, hA + 2, BUBBLE_INK); run(tx + 1, tx + 2, hA + 2, BUBBLE_FILL); px(tx + 3, hA + 2, BUBBLE_INK);
    px(tx, hA + 3, BUBBLE_INK); px(tx + 1, hA + 3, BUBBLE_FILL); px(tx + 2, hA + 3, BUBBLE_INK);
    run(tx, tx + 1, hA + 4, BUBBLE_INK);
  }
  const out = { cv, bump, tailH };
  bubbleCache.set(key, out);
  return out;
}

// A small outlined pixel disk for the thought trail. r in art pixels.
function drawPixelDisk(cx, cy, r) {
  const P = BUBBLE_PX;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d = x * x + y * y;
      if (d > r * r + r * 0.8) continue;
      const edge = d > (r - 1) * (r - 1) + (r - 1) * 0.8;
      ctx.fillStyle = edge ? BUBBLE_INK : (y >= r - 1 ? BUBBLE_SHADE : BUBBLE_FILL);
      ctx.fillRect(Math.round(cx / P + x) * P, Math.round(cy / P + y) * P, P, P);
    }
  }
}

// The picture a line names, drawn into a PIC-sized square at x,y. Pickups are
// their own in-game sprites; the enemy is the HUD's own portrait treatment —
// dark square, gold rule, head cropped off the idle frame — applied to the
// stage's enemy sheet, so it reads as the same family as Will's portrait up
// in the corner.
const PIC = 40;
function drawTutorialPicture(kind, x, y, S = PIC) {
  if (kind === 'enemy') {
    const v = STAGES[state.stageIndex].enemyVariants[0];
    hud.drawPortrait(images['enemy_' + v], ENEMY_SPRITES[v].atlas, x, y, S);
    return;
  }
  const img = kind === 'bag' ? images.bag : kind === 'champagne' ? images.champagne : null;
  if (!img || !img.naturalWidth) return;
  const k = Math.min(S / img.naturalWidth, S / img.naturalHeight);
  const w = img.naturalWidth * k;
  const h = img.naturalHeight * k;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x + (S - w) / 2, y + (S - h) / 2, w, h);
  ctx.restore();
}

// Icons drawn INSIDE a line of text, where tutorial.js put a private-use
// stand-in: the game's money bag (BAG_ICON) and plain ◀ / ▶ triangles
// (ARROW_L / ARROW_R — see tutorial.js for why they are not typed glyphs).
// Measured and drawn here so the wrap, the bubble width and the typewriter all
// treat each one as a single glyph of its own width.
const ICON = 20;
const ICON_PAD = 2;
const ARROW_W = 11;        // a 15px bold face's ◀ is about this wide
const INLINE = {
  [BAG_ICON]: { w: ICON + ICON_PAD * 2,
    draw: (x, y) => drawTutorialPicture('bag', x + ICON_PAD, y - ICON / 2, ICON) },
  [ARROW_L]: { w: ARROW_W, draw: (x, y) => drawArrow(x, y, -1) },
  [ARROW_R]: { w: ARROW_W, draw: (x, y) => drawArrow(x, y, 1) },
};
const INLINE_RE = new RegExp(`([${Object.keys(INLINE).join('')}])`);
function drawArrow(x, y, dir) {
  const h = 12;
  ctx.beginPath();
  if (dir < 0) { ctx.moveTo(x + ARROW_W - 1, y - h / 2); ctx.lineTo(x + ARROW_W - 1, y + h / 2); ctx.lineTo(x + 1, y); }
  else { ctx.moveTo(x + 1, y - h / 2); ctx.lineTo(x + 1, y + h / 2); ctx.lineTo(x + ARROW_W - 1, y); }
  ctx.closePath();
  ctx.fill();              // in the bubble's current ink (BUBBLE_INK)
}
function measureRich(s) {
  return s.split(INLINE_RE).reduce((w, seg) =>
    w + (INLINE[seg] ? INLINE[seg].w : seg ? ctx.measureText(seg).width : 0), 0);
}
function fillRich(s, x, y) {
  for (const seg of s.split(INLINE_RE)) {
    if (INLINE[seg]) { INLINE[seg].draw(x, y); x += INLINE[seg].w; }
    else if (seg) { ctx.fillText(seg, x, y); x += ctx.measureText(seg).width; }
  }
}

function drawTutorialBubble(d) {
  const text = d.pages[d.page];
  const pic = d.pictures[d.page] || null;
  const shown = Math.min(text.length, Math.floor(d.pageT / TUTORIAL_TICKS_PER_CHAR));
  const full = shown >= text.length;
  const held = tutorialHeld(d);
  const p = state.player;
  const z = camera.zoom;
  const P = BUBBLE_PX;
  const style = bubbleStyle;
  // His head in screen px: the sprite stands CHAR_DRAW_H tall on the bottom
  // of his hitbox.
  const headX = (p.x + p.w / 2 - camera.x) * z;
  const headY = (p.y + p.h - CHAR_DRAW_H - camera.y) * z;

  ctx.save();
  ctx.font = '700 15px sans-serif';
  const margin = 12;
  const padX = 14;
  const padY = 11;
  const lineH = 20;
  const picGap = pic ? 10 : 0;
  const picW = pic ? PIC : 0;
  const maxW = Math.min(canvas.width - margin * 2, 270);
  // Wrapped from the WHOLE page so the bubble is its final size from the
  // first letter and the words type into place rather than reflowing.
  // A '\n' in a line is a hard break (the client's cards are two-line).
  // Laid out ONCE per card and canvas width, not every frame: the wrap is a
  // regex split and a measureText per word, and draw() runs at the display's
  // rate — 120 times a second on a ProMotion phone — for a layout that only
  // changes when the page does.
  const layoutKey = `${d.page}|${canvas.width}`;
  if (!d.layout || d.layout.key !== layoutKey) {
    const ls = text.split('\n').flatMap((par) => wrapText(par, maxW - padX * 2 - picW - picGap, measureRich));
    d.layout = { key: layoutKey, lines: ls, textW: Math.max(...ls.map((l) => measureRich(l))) };
  }
  const { lines, textW } = d.layout;
  const contentW = picW + picGap + textW;
  const contentH = Math.max(pic ? PIC : 0, lines.length * lineH);
  const wA = Math.max(24, Math.ceil((contentW + padX * 2) / P));
  const hA = Math.ceil((contentH + padY * 2) / P);
  const w = wA * P;
  const h = hA * P;

  // Up and to the right of his head, per the drawing; on the pixel grid, on
  // screen, and under the HUD.
  const top = hud.pauseRect.y + hud.pauseRect.h + 20;
  const gap = style === 'speech' ? 8 : 34;             // room for tail / trail
  const snap = (v) => Math.round(v / P) * P;
  const bx = snap(Math.min(Math.max(headX - 22, margin), canvas.width - margin - w));
  const by = snap(Math.max(headY - gap - h, top));
  // Tail foot sits over his head, kept clear of the rounded corners.
  const tailX = Math.min(Math.max(Math.round((headX - bx) / P) - 1, 4), wA - 10);

  const spr = bubbleSprite(wA, hA, style, tailX);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(spr.cv, bx - spr.bump * P, by - spr.bump * P,
    spr.cv.width * P, spr.cv.height * P);

  if (style === 'thought') {
    const ax = Math.min(Math.max(headX + 8, bx + 18), bx + w - 18);
    const ay = by + h + 4;
    const sx = headX + 4;
    const sy = headY - 2;
    drawPixelDisk(sx + (ax - sx) * 0.62, sy + (ay - sy) * 0.62, 4);
    drawPixelDisk(sx + (ax - sx) * 0.28, sy + (ay - sy) * 0.28, 2);
  }

  const cx = bx + (w - contentW) / 2;
  if (pic) drawTutorialPicture(pic, cx, by + (h - PIC) / 2);

  ctx.fillStyle = BUBBLE_INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tx = cx + picW + picGap;
  const ty = by + (h - lines.length * lineH) / 2;
  let left = shown;
  lines.forEach((line, i) => {
    if (left <= 0) return;
    fillRich(line.slice(0, left), tx, ty + lineH * (i + 0.5));
    left -= line.length + 1;   // +1: the space or '\n' it was split on
  });

  // A small pixel ▼ once the page has finished typing — until then a press
  // finishes the line rather than turning the page, so it would lie. Off,
  // too, while a held card's take is still playing (tutorialHeld).
  if (full && !held) {
    const bob = Math.floor(state.tick / 16) % 2 ? P : 0;
    const ax = bx + w - 7 * P;
    const ay = by + h - 7 * P + bob;
    ctx.fillStyle = BUBBLE_INK;
    ctx.fillRect(ax, ay, 5 * P, P);
    ctx.fillRect(ax + P, ay + P, 3 * P, P);
    ctx.fillRect(ax + 2 * P, ay + 2 * P, P, P);
  }
  ctx.restore();
}

function drawOverlayText(lines, buttons = []) {
  screenButtons.length = 0;
  ctx.save();
  ctx.fillStyle = 'rgba(6,3,12,0.72)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd66e';
  const bh = 52;
  const gap = 12;
  // Centre the WHOLE card — text plus buttons — rather than the text alone,
  // or adding a button pushes the heading off centre and the screen looks like
  // it slipped.
  const textH = lines.reduce((n, [, size]) => n + size + 14, -14);
  const stackH = textH + (buttons.length ? 26 + buttons.length * bh
    + (buttons.length - 1) * gap : 0);
  let y = (canvas.height - stackH) / 2 + lines[0][1] / 2;
  for (const [text, size, color] of lines) {
    ctx.font = `700 ${size}px sans-serif`;
    ctx.fillStyle = color || '#ffd66e';
    ctx.fillText(text, canvas.width / 2, y);
    y += size + 14;
  }
  const bw = Math.min(300, canvas.width * 0.72);
  const bx = canvas.width / 2 - bw / 2;
  let by = y + 12;
  for (const b of buttons) {
    drawButtonPlate(bx, by, bw, bh, b.label, 17, b.tone);
    screenButtons.push({ x: bx, y: by, w: bw, h: bh, action: b.action, label: b.label });
    by += bh + gap;
  }
  ctx.restore();
}

function draw() {
  // FIRST, AND IN draw() RATHER THAN update(). The screen can change part way
  // through update() — the playing branch is what sets `stageClear` — so a
  // sync at the top of update() is reading a state that is one tick stale, and
  // the frame gets painted with the pads still up over the stage-clear card.
  // Measured: exactly three such frames in a four-stage run, one per
  // transition. draw() is the last thing to run before the browser's paint,
  // and a class set inside a rAF callback lands in that same paint, so this
  // costs nothing and there is no frame in between.
  syncPads();
  // ⚠️ BEFORE THE LOADING BRANCH, NOT AFTER. The whole point is that this wins
  // against the card that was covering it, so it has to be tested first. It
  // repaints every frame, so nothing can paint over it either.
  if (bootError) {
    ctx.fillStyle = '#140a0a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawOverlayText([
      ['ASSET LOAD FAILED', 20, '#e0435f'],
      ["the game could not finish loading", 13, 'rgba(255,255,255,0.7)'],
    ], [{ label: 'RETRY', action: retryBoot }]);
    return;
  }
  if (state.screen === 'loading' || !images) {
    ctx.fillStyle = '#0a0810';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // ── THE BACKGROUND LOADS FIRST, AND THE LOADER SHOWS IT ──────────────
    //
    // Client: "loading screen transition — background needs to load first."
    // The boot used to be a black rectangle with LOADING on it until every
    // image in the game had arrived, which on a phone is the first thing
    // anybody sees of this and says nothing about what they are waiting for.
    // The title plate is now fetched in its own first pass (see the two-stage
    // load at the bottom of this file) and painted here the moment it lands,
    // so the wait happens ON the artwork and the title screen comes up out of
    // the same picture instead of cutting to it.
    if (bootPlate && bootPlate.width) {
      const cover = Math.max(canvas.width / bootPlate.width,
        canvas.height / bootPlate.height);
      const w = bootPlate.width * cover;
      const h = bootPlate.height * cover;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(bootPlate, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      ctx.restore();
    }
    drawOverlayText([['LOADING…', 22]]);
    return;
  }

  // The attract screen replaces the world entirely — there is no level behind
  // it to draw, and on boot there is not even one built yet.
  if (state.screen === 'title') {
    // Keep where the painting landed — the OPTIONS hit test converts through
    // it, so the button follows the art on any screen instead of living at a
    // guessed screen coordinate.
    // NO BLACK CARD. It is gone at the client's call — "we're removing the tap
    // anywhere blank screen, we'll figure out another way to get the music to
    // play from the home screen." So the card reveals itself the moment the
    // game loads, and the first input is still spent on the audio, over his
    // painting with PRESS START pulsing rather than over an empty screen.
    const introT = state.screenT - state.introAt;
    state.musicShown = musicIsLive();
    state.titleBox = title.draw(images, state.tick, introT <= INTRO_TICKS, introT,
      // ⚠️ THE BOX SHOWS WHETHER SOUND CAN ACTUALLY COME OUT, NOT WHAT IS
      // STORED. Client, on the installed PWA: "shows checked when no music is
      // on in first load of game... when I hit options music starts."
      //
      // This drew soundEnabled() alone, which is the PREFERENCE. A player who
      // ticked MUSIC on a previous visit comes back to wh_sound === 'on', so
      // the box drew itself CHECKED — while iOS had released no audio yet,
      // because opening a PWA from the home screen is a gesture on the OS and
      // not on us. Ticked box, total silence, and nothing on screen asking
      // for the tap that would fix it. His next tap landed on OPTIONS, that
      // counted as the gesture, and the theme came up from a control that has
      // nothing to do with music — which is exactly how he found it.
      //
      // The box exists to COLLECT that gesture. Showing it already satisfied
      // is the one state in which it cannot do its job, and that state is
      // every returning player's first load. So it now reads unchecked and
      // breathing whenever the audio is not actually live, whatever is
      // stored, and the tap handler above toggles from what is SHOWN so the
      // press always moves toward sound.
      //
      // ⚠️ NOT REPRODUCIBLE IN THIS CONTAINER. Headless Chromium resumes its
      // AudioContext without a gesture even when started with
      // --autoplay-policy=document-user-activation-required — measured, it
      // reports 'running' and a loud bus on first load. This is a Safari/PWA
      // behaviour and the harness cannot see it, which is the standing
      // warning in docs/STATUS.md about Chrome checks and a Safari phone.
      state.musicShown,
      // Ticks since the MUSIC box was last pressed, so it can flash back. A
      // press that has never happened is effectively infinitely old.
      state.musicPressTick == null ? 1e9 : state.tick - state.musicPressTick,
      mousePos,
      // The banner says ENTER THE CONTEST or SEE THE BOARD depending on this
      // — or, once the dashboard has closed the contest, 'closed'.
      contestIsOpen() ? isRegistered() : 'closed');
    return;
  }

  // The credits roll is its own whole screen too, same reason the results
  // board (right below) is checked up here rather than after a wasted world
  // render underneath it.
  if (state.screen === 'creditsRoll') {
    credits.draw(state.screenT);
    screenButtons.length = 0;
    // A visible way out, not just the undiscoverable tap-anywhere-after-30-
    // ticks the roll already has for confirmPressed(). Client: "skip/back
    // button should be available." Same arming delay as the other overlay
    // screens' buttons (stageClear/gameOver/complete) rather than the jump
    // button's own 30-tick guard — this is its own hit target, not the same
    // input the previous screen's confirm press could carry through on.
    if (state.screenT > 20) {
      const bw = Math.min(110, canvas.width * 0.3);
      const bh = 38;
      const bx = canvas.width - bw - 16;
      // Above the safe line, not the canvas foot — the canvas can run past
      // the visible screen in the installed app (see reservedBottom).
      const by = canvas.height - still.reservedBottom(canvas.height) - bh - 20;
      drawButtonPlate(bx, by, bw, bh, 'SKIP', 15);
      screenButtons.push({ x: bx, y: by, w: bw, h: bh,
        action: finishCredits, label: 'SKIP' });
    }
    return;
  }

  // The results board is a whole screen of its own, and it covers the frame.
  // It used to be checked further down, AFTER a full world render that it
  // then painted over — a wasted backdrop, undercroft, tile and entity pass
  // every frame you sat looking at your score, and a hard crash if it was
  // ever reached without a level built.
  if (state.screen === 'complete') {
    // THE CROWD SWAYS. His "ship it flat first, re-cut after" is done — the
    // crowd is lifted off the new PORTRAIT painting by
    // tools/cut_ending_crowd.py and sheared about a pivot at its own feet, so
    // the front row stays planted and only the heads move. Will Hill is left
    // in the base: the band starts to the right of him.
    const box = still.draw(images.ending_base, ENDING_CARDS.map((c) => ({
      ...c, img: images[`ending_${c.key}`],
    })), state.tick, 1, 0, null, ENDING_SAFE);
    // His plate carries its own SHOWTIME, its own eight stat LABELS and its
    // own RESTART button. The only thing drawn onto it is eight numbers.
    ending.draw(statsFrom(state.finalLog, state.score, state.distanceM || 0),
      state.screenT, box);
    // ⚠️ ENDING_W/ENDING_H, NOT THE TITLE PLATE'S. Mapping this rect through
    // title.js's SRC_W/SRC_H is what put the old ending's prompt glow at x=605
    // on a 430px phone — off the right edge, so it never once appeared. Both
    // constants were called SRC_W. docs/LESSONS.md 21.
    still.pulsePrompt(box, ENDING_RESTART, ENDING_W, ENDING_H, state.tick);
    // ── AND THE BUTTON HERE IS ALREADY PAINTED ─────────────────────────
    //
    // RESTART is a gold plate in his artwork and pulsePrompt is throbbing it.
    // Drawing one of mine on top would be a live copy of his own control on
    // his own painting — the objection that put every cabinet button under his
    // lettering rather than beside it. So his plate IS the hit target, with
    // nothing drawn.
    //
    // ⚠️ AND IT HAS TO BE REGISTERED, not left to tap-anywhere, because
    // tap-anywhere is gone. Without this the ending is a dead end on a phone.
    screenButtons.length = 0;
    if (box) {
      const S = box.dw / ENDING_W;
      screenButtons.push({
        x: box.dx + ENDING_RESTART.x * S, y: box.dy + ENDING_RESTART.y * S,
        w: ENDING_RESTART.w * S, h: ENDING_RESTART.h * S,
        action: restartRun, label: 'RESTART',
      });
    }
    return;
  }

  // Riding MARTA between neighbourhoods — the map replaces the world
  // entirely, so it returns before any of the stage draw runs.
  if (state.screen === 'riding') {
    // The Underground plate IS Five Points, so the interstitial stands in the
    // game's own art rather than in a pattern invented for this screen.
    martaMap.draw(state.rideFrom, STAGES[state.rideTo].id,
      Math.min(1, state.screenT / rideTicksFor(state.rideFrom, STAGES[state.rideTo].id)),
      STAGES[state.rideTo].name, images.martamap);
    return;
  }

  const level = state.level;
  const player = state.player;
  const stage = STAGES[state.stageIndex];
  // The stage's image set: `base` plus one entry per multiplane card. Stages
  // that have not been cut yet just get `base`.
  const bgImages = { base: images[stage.id] };
  for (const c of stage.bg.cards || []) bgImages[c.key] = images[`${stage.id}_${c.key}`];

  // Paint order mirrors Jandé's: screen-space backdrop, screen-space
  // undercroft, then ONE world-transformed block, then screen-space HUD.
  const groundY = camera.groundScreenY();
  const slabPx = SLAB_R * T * camera.zoom;

  backdrop.drawFar(bgImages, stage, camera, state.tick);
  undercroft.draw(stage, groundY, slabPx, camera, state.tick);

  renderer.withCameraTransform(camera, () => {
    // `genC` is the streaming generator's write head — the renderer needs it
    // to know which columns have stopped changing and can be baked.
    renderer.drawTiles(level.map, camera, (c, r) => isSolid(level.map, c, r), level.genC);
    // Straight after the tiles and before anything else: the holes have to be
    // drawn, not just left undrawn. See drawPitMouths in render/renderer.js.
    // `stage.under` goes in so the mouth can be backed with the section's own
    // strata: the slab band is the one band the undercroft does not cover, and
    // without a backing the hole showed the sky gradient through it.
    renderer.drawPitMouths(level.map, camera,
      (c, r) => isSolid(level.map, c, r), level.genC, stage.under);
    // Light pools go down BEFORE the entities, so characters stand in the
    // light rather than having it painted over them.
    renderer.lighting.drawGroundPools(camera, stage);
    renderer.drawFinishLine(finishLineX(level), state.tick);
    // The bags ride Will Hill's own power curve — they swell while they are
    // paying double and shrink back when that stops. The BOTTLES do not: a
    // bottle you have not picked up yet is not part of the effect, and growing
    // the next one while the last is still burning would say it is.
    // Date.now() here, not the update loop's `now` — that one is local to
    // stepWorld and this is the draw. Same clock, read again.
    const champMs = Math.max(0, player.invulnerableUntil - Date.now());
    // Grown AND blue while the champagne is lit — the two say the same thing,
    // that these are paying double right now. The glow goes cool with them.
    const bagImg = champMs > 0 ? images.bagBlue : images.bag;
    const bagGlow = champMs > 0 ? 'rgba(120,180,255,0.34)' : 'rgba(255,206,110,0.30)';
    for (const bag of level.bags) renderer.drawPickup(bag, bagImg, state.tick, bagGlow, champMs);
    for (const bottle of level.champagnes) renderer.drawPickup(bottle, images.champagne, state.tick, 'rgba(255,240,170,0.34)');
    for (const hz of level.obstacles) renderer.drawHazard(hz);
    // STOMP-OUT draw order: the enemy in the `back` slot goes down BEFORE the
    // body so the body reads as lying in front of it, and the two side
    // stompers go down after. Outside the beat this is just the normal loop.
    const [behind, infront] = state.stompT !== undefined
      ? splitStompers(state.stompers) : [[], []];
    const back = new Set(behind);
    for (const e of level.enemies) {
      if (back.has(e)) renderer.drawEnemy(e, images['enemy_' + e.variant], ENEMY_SPRITES[e.variant].atlas, stage);
    }
    for (const e of level.enemies) {
      if (!back.has(e) && !infront.includes(e)) renderer.drawEnemy(e, images['enemy_' + e.variant], ENEMY_SPRITES[e.variant].atlas, stage);
    }
    renderer.drawPlayer(player, images.player, PLAYER_SPRITE.atlas, stage, state.tick);
    for (const e of infront) renderer.drawEnemy(e, images['enemy_' + e.variant], ENEMY_SPRITES[e.variant].atlas, stage);
    if (state.dust && state.dust.length) renderer.drawDust(state.dust);
    // The getaway: each one running off with a bag of your money.
    for (const e of state.stompers || []) {
      if (e.carrying) renderer.drawCarriedBag(e, images.bag, ENEMY_SPRITES[e.variant].atlas, state.tick);
    }
    renderer.lighting.drawBloom(camera, stage);
  });

  backdrop.drawVignette();

  const champLeft = Math.max(0, player.invulnerableUntil - Date.now());
  hud.draw({
    score: state.score,
    distanceM: Math.max(0, (player.x - 3 * T) / T),
    hearts: state.hearts,
    maxHearts: player.maxHearts,
    stageName: stage.name,
    champagneFrac: champLeft / (CHAMPAGNE_SECONDS * 1000),
    combo: state.combo,
    portraitImg: images.player,
    portraitAtlas: PLAYER_SPRITE.atlas,
  });

  // Above the pause menu / stage-clear chain below: the two states are
  // mutually exclusive (the tutorial only ever runs on `state.screen ===
  // 'playing'`, and update() froze the world for it via the early return in
  // the 'playing' branch above), but the box has to paint LAST so it sits on
  // top of the HUD it is standing over.
  if (state.dialogue) drawTutorialBubble(state.dialogue);

  if (state.screen === 'paused') {
    drawPauseMenu(stage);
  } else if (state.screen === 'stageClear') {
    // PM: "let's add a score here. So people can see how much they have before
    // entering a new level." Same line GAME KNOCKED draws — though that card
    // now sizes it up at the client's ask; mid-run the money is a readout, not
    // the headline, so 18 stays right here.
    drawOverlayText([
      ['STAGE CLEAR', 28],
      [stage.name.toUpperCase(), 15, '#e8d9a0'],
      [`$${state.score.toLocaleString()}`, 18],
    ], buttonsFor('stageClear'));
  } else if (state.screen === 'gameOver') {
    // GAME KNOCKED — the client's wording, and it is player slang, not a
    // typo for "knocked out". Leave it exactly as written. He is not dead:
    // "GAME OVER" in blood red over a body reads far grimmer than this game
    // is meant to be. He got jumped and robbed; he gets back up.
    // The prompt has to say WHICH it is. Pressing JUMP either spends the
    // continue and puts you back at the top of this stage, or starts a fresh
    // run — and a player who thinks they are continuing when they are not
    // has lost a run to an ambiguous line of text.
    // The prompt no longer has to carry which-thing-JUMP-does — the buttons
    // say it. What is left is the state: the score, and whether there is a
    // continue to spend.
    // The dollar figure is the biggest thing on the card, above the heading —
    // client: "Once you've been knocked your score should be a lot larger."
    // 40 here where STAGE CLEAR keeps 18; the two cards stop being twins on
    // this one line on purpose. drawOverlayText spaces each line by its own
    // size, so the stack absorbs it.
    drawOverlayText(state.continues > 0 ? [
      ['GAME KNOCKED', 28, '#e8a13f'],
      [`$${state.score.toLocaleString()}`, 40],
      [`${state.continues} CONTINUE`, 15, '#8fe08f'],
      [`back at ${STAGES[state.stageIndex].name}`, 13, 'rgba(255,255,255,0.7)'],
    ] : [
      ['GAME KNOCKED', 28, '#e8a13f'],
      [`$${state.score.toLocaleString()}`, 40],
      ['no continues left', 13, 'rgba(255,140,120,0.85)'],
    ], buttonsFor('gameOver'));
  }
}

const loop = createLoop({ update, draw });

const imageManifest = {
  player: PLAYER_SPRITE.url,
  bag: PROP_SPRITES.bag,
  bagBlue: PROP_SPRITES.bagBlue,
  champagne: PROP_SPRITES.champagne,
  // The client's stylized MARTA rail map, for the between-stage screen.
  martamap: martaMapArt,
  // The two still scenes: an inpainted base plus the pieces cut off it that
  // move. See render/title.js and render/ending.js.
  ...TITLE_IMAGES,
  ...ENDING_IMAGES,
};
for (const [v, sp] of Object.entries(ENEMY_SPRITES)) imageManifest['enemy_' + v] = sp.url;
const stagePlates = (stages) => {
  const m = {};
  for (const s of stages) {
    m[s.id] = s.bg.img;
    for (const c of s.bg.cards || []) m[`${s.id}_${c.key}`] = c.img;
  }
  return m;
};
Object.assign(imageManifest, stagePlates(STAGES));

// ── FIRST-LOAD DEFERRAL: THE BOOT BUYS THE TITLE AND STAGE ONE ───────────
//
// ~2.2 MB of the boot was art nobody can see before the first ride: stages
// 2-4's plates and cards, and the MARTA map. The boot now loads everything
// EXCEPT those keys; the rest is fetched quietly the moment the title is up,
// so by the first stage clear it has long since arrived — and on a
// production visit the service worker caches it as it lands, which is what
// makes the SECOND visit instant as well. The ending art stays in the boot
// on purpose: it is 0.36 MB and the moment it is needed is the worst moment
// to discover it missing.
//
// The ?stage= dev flag boots straight into a later stage, so whichever stage
// it names rides along in the boot set — the flag keeps working and
// tools/harness/stageflag.mjs keeps grading it.
//
// The safety is the platform hold in update()'s 'riding' branch: a player
// who outruns the background load waits on the map screen instead of
// stepping into a stage backdrop.js would happily draw with no city in it.
const BOOT_STAGES = new Set([0, startStageIndex()]);
const LATE_KEYS = new Set(['martamap']);
STAGES.forEach((s, i) => {
  if (BOOT_STAGES.has(i)) return;
  LATE_KEYS.add(s.id);
  for (const c of s.bg.cards || []) LATE_KEYS.add(`${s.id}_${c.key}`);
});
const bootManifest = {};
for (const [k, url] of Object.entries(imageManifest)) {
  if (!LATE_KEYS.has(k)) bootManifest[k] = url;
}

// THE TITLE ITSELF NEEDS ONLY PASS 1. Audited: on canvas, the title screen
// reads title_*/tp_* keys and nothing else; the contest form, OPTIONS panel
// and HOW TO PLAY are DOM and load their own files. So the title shows the
// moment ITS art lands, and everything below splits the remainder in two:
// REST (sprites, props, ending, the boot stages — what a RUN needs) and
// LATE (the other stages and the map — what the RIDE gate covers). The one
// canvas exit from the title is startRun(), which holds on REST.
const REST_KEYS = new Set(
  Object.keys(bootManifest).filter((k) => !(k in TITLE_IMAGES)));

// The background loaders. Idempotent and self-healing: pump() anywhere a
// missing image could hurt — at the title, at a run start, on every held
// tick — and it fetches only what is still missing, one flight at a time. A
// failed flight clears itself (after a short cooldown, so a dead network is
// not hammered at frame rate) and counts consecutive failures, so a hold
// can ESCALATE to the bootError card instead of spinning forever — the
// repo's standing rule is that no failure may present as eternal LOADING.
// images.js already gives each file its own timeout and one cache-busted
// retry per flight.
//
// ⚠️ THE TIME-OF-DAY GUARD. applyTimeOfDay() can swap every plate while a
// flight is still in the air, and the two halves share manifest KEYS — the
// renderer looks up `images[stage.id]` either way. A resolved flight
// therefore only lands entries whose URL is STILL the manifest's answer for
// that key; a stale half is discarded, exactly as todWant discards the
// panel's own superseded loads.
function makeLoader(keys) {
  const L = { flight: null, retryAt: 0, fails: 0 };
  L.done = () => {
    if (!images) return false;
    for (const k of keys) if (!images[k]) return false;
    return true;
  };
  L.pump = () => {
    if (!images) return null;   // pass 1 not done — the boot chain drives this
    const want = {};
    for (const k of keys) if (!images[k]) want[k] = imageManifest[k];
    if (Object.keys(want).length === 0) return null;   // everything is in
    if (L.flight) return L.flight;
    if (performance.now() < L.retryAt) return null;
    L.flight = loadImages(want).then((loaded) => {
      L.flight = null;
      L.fails = 0;
      for (const [k, img] of Object.entries(loaded)) {
        if (imageManifest[k] === want[k]) images[k] = img;
      }
    }).catch(() => {
      L.flight = null;
      L.fails += 1;
      L.retryAt = performance.now() + 3000;
    });
    return L.flight;
  };
  return L;
}
const restLoad = makeLoader(REST_KEYS);
const lateLoad = makeLoader(LATE_KEYS);
// REST strictly before LATE: a run is possible before the ride needs stage
// two, never the other way round.
function pumpLoads() {
  return restLoad.done() ? lateLoad.pump() : restLoad.pump();
}
// THE MUSIC RIDES THE SAME TRAIN. Client, after the map-cue lesson repeated
// itself on stage entries: "everything needs to be ready on my game even if
// it cost me a little bit of load upfront." Every cue element is built with
// preload='none' — deliberately, so ten tracks never raced the boot — which
// means a cue's DOWNLOAD used to start the moment its screen first asked
// for it. The map cue got warm() at 55% of a stage; the STAGE cues never
// got warmed at all, so entering a neighbourhood on a cold cache fetched
// its soundtrack right then, and the music came in late. warm() is
// idempotent and fetches without playing (and without needing the audio
// gesture), so the driver below warms the whole soundtrack behind the art:
// stage one's cues the moment a run is possible, everything else once the
// images are done. The service worker then holds the bytes across visits.
// Staggered, one cue at a time: warm() also kicks a decode for a cut-loop
// cue when the audio context is awake. (Will Hill's whole songs are marked
// `stream` in music.js and are never decoded — at 46-61MB of Float32 each
// they would be exactly the memory spike this stagger was written to avoid.)
const warmedSlots = new Set();
function warmMusic(slots) {
  const todo = slots.filter((s) => !warmedSlots.has(s));
  for (const s of todo) warmedSlots.add(s);
  let i = 0;
  const step = () => {
    if (i >= todo.length) return;
    try { audio.music.warm(todo[i]); } catch (_e) { /* never hurts */ }
    i += 1;
    setTimeout(step, 900);
  };
  step();
}

// The driver: keeps pumping until everything is in, riding the cooldowns.
// pump()'s promise never rejects (the catch is inside), so this cannot leak
// an unhandled rejection; when both loaders are done it stops, leaving the
// full soundtrack warm. Order: title art (already in) -> REST images ->
// stage one's cues -> LATE images -> the rest of the soundtrack.
function backgroundLoad() {
  const f = pumpLoads();
  if (f) { f.then(backgroundLoad); return; }
  if (restLoad.done()) warmMusic(['title', 'stage_01', 'map_01_02']);
  if (!restLoad.done() || !lateLoad.done()) { setTimeout(backgroundLoad, 3200); return; }
  // stage_05 / map_04_05 are REPRISE keys aliasing stage_01 / map_01_02's
  // own files (music.js) — warming them costs nothing but keeps this list
  // honest against STAGE_SLOTS, so a future real Buckhead cue is warmed the
  // day it lands.
  warmMusic(['stage_02', 'map_02_03', 'stage_03', 'map_03_04', 'stage_04',
    'map_04_05', 'stage_05', 'ui_pause', 'credits']);
}

// Is stage i's full image set — base plate plus every card — actually
// loaded? Key shapes mirror stagePlates exactly. backdrop.js skips a
// missing image SILENTLY, so "it renders" proves nothing; this asks.
function stageArtReady(i) {
  const s = STAGES[i];
  if (!s || !images || !images[s.id]) return false;
  for (const c of s.bg.cards || []) {
    if (!images[`${s.id}_${c.key}`]) return false;
  }
  return true;
}

// ── SWAPPING DAY FOR NIGHT WITHOUT RESTARTING THE GAME ───────────────────
//
// See onTimeOfDayChange. The music keeps playing, the audio graph stays
// unlocked, the panel stays open and on the same pane, and nothing blinks.
//
// The ONLY reason this is cheap: `STAGES` is imported by this file and no
// other, `TIME_OF_DAY` is imported by nothing at all, and every renderer
// reads `stage.tod` off the stage object handed to it on the frame it draws.
// So there is no rig to tear down — there are four objects to replace.
//
// ⚠️ LOAD FIRST, SWAP SECOND, both halves valid throughout. The incoming
// plates are fetched while the outgoing ones stay live; STAGES and `images`
// change together, in one tick, only once every new image has decoded. START
// pressed mid-swap gives the half you were already in, whole. The array is
// mutated in place rather than reassigned because it is an imported binding.
//
// A second switch while one is in flight simply supersedes it: `todWant`
// records what was last asked for, and a resolved load that is no longer the
// answer is discarded rather than applied on top of the newer one.
let todWant = STAGES[0] ? STAGES[0].tod : 'night';
function applyTimeOfDay() {
  const want = timeOfDay();          // the panel has already written the choice
  todWant = want;
  if (STAGES[0] && STAGES[0].tod === want) return Promise.resolve(true);
  const next = resolveStages(want);
  return loadImages(stagePlates(next)).then((loaded) => {
    if (todWant !== want) return false;   // superseded by a later switch
    Object.assign(images, loaded);
    Object.assign(imageManifest, stagePlates(next));
    STAGES.length = 0;
    STAGES.push(...next);
    return true;
  }).catch(() => false);              // keep the half that still works
}

// ── THREE-STAGE LOAD: THE TITLE, THE RUN, THEN THE REST ────────────────
//
// Everything used to arrive in one pass, so the first paint of the whole
// product was a black rectangle for as long as the slowest stage plate took
// — and even split in two, the title still waited on every sprite and stage
// plate it never draws. Now the title goes up the moment ITS OWN art lands
// (pass 1, ~3 MB); REST — sprites, props, stage one, the ending — comes down
// while the player is reading it, with startRun() holding on the LOADING
// card in the rare case a tap beats it; and stages 2-4 plus the MARTA map
// come last, covered by the ride gate (see FIRST-LOAD DEFERRAL above).
// `images` starts as the pass-1 set and the loaders merge into it — safe
// because the title screen was audited to read only pass-1 keys on canvas,
// and every other canvas screen sits behind one of the two holds.
//
// ⚠️ AND THE LOOP STARTS FIRST OF ALL. It used to be started inside the
// load's .then(), which meant draw() never ran while loading and the
// LOADING… screen it carefully painted was never once on screen — the boot
// was just the page's own black. update() returns early on the loading
// screen, so running the loop this early is free.
// ── THE SERVICE WORKER ───────────────────────────────────────────────────
//
// Client: "a new pwa from the site takes as long to load as well." That is
// the whole reason this exists — an installed PWA WITHOUT a service worker
// precaches nothing, so every cold open refetches the game. Measured on the
// production build: 101 images, 8.99 MB, all of it before PRESS START.
//
// GitHub Pages sends `cache-control: max-age=600` on everything, hashed
// assets included, and cannot be configured. So ten minutes after a visit the
// browser revalidates all hundred-odd files — a hundred round trips on a
// phone, slow even though every answer is 304 and no bytes move. The worker
// serves hashed assets from its own cache with no revalidation at all, which
// is sound because the hash in the filename IS the version.
//
// ⚠️ REGISTERED AFTER THE LOAD STARTS, NOT BEFORE. Registration competes for
// the same connections as the boot images; doing it first makes the FIRST
// visit slower to speed up the second. It is also PROD-only — Vite folds this
// whole block out of the dev bundle, which keeps it away from the harnesses.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // A failure here must never affect the game: the worker is an accelerator,
    // and a browser that refuses it (private mode, storage pressure, an old
    // iOS) should simply get the game at today's speed.
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// ── HAPTICS FOR THE CANVAS BUTTONS — iOS ONLY, BY CONSTRUCTION ───────────
//
// Client: "I want all buttons with haptic feedback — the start button...
// every button should have haptic feedback." The DOM buttons already buzz
// (haptics.attachAll in panel.js), but PRESS START, the contest banner,
// OPTIONS, MUSIC, the pause control and every between-screen button are
// PAINTED on the canvas — there is no element under the thumb, and on iOS
// the only haptic that exists is WebKit reacting to a real switch control.
// So each canvas button gets an invisible overlay host carrying a switch
// (haptics.attach), and the overlay forwards the real CLICK directly into the
// canvas action — synchronously, while WebKit still considers it a trusted
// media gesture. Click is intentional here: older Safari can reject media on
// pointerdown and only release it on touchend/click. Re-dispatching a synthetic
// PointerEvent worked on current iPhones but left Start unable to unlock music
// on older WebKit. Off iOS (and off ?haptest=1) none of this exists: the guard
// is isSwitchRoute(), which is why no desktop harness ever sees an overlay.
//
// Rects re-sync 5x/sec and on resize — cheap for a handful of divs, and it
// keeps the hosts glued to homeLayout through rotation and the screen
// changes without wiring an event into every draw path.
if (haptics.wantsSwitches && haptics.wantsSwitches()) {
  const layer = document.createElement('div');
  layer.id = 'hapticLayer';
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5';
  document.body.appendChild(layer);
  const hosts = new Map();
  const forward = (e) => {
    const p = pressPoint(e);
    // Deliberately do not prevent the real switch event: its native activation
    // is what produces the iOS haptic. The game action and audio unlock still
    // run before this trusted event returns.
    handleCanvasPress(p.clientX, p.clientY);
  };
  const place = (key, r, s) => {
    let d = hosts.get(key);
    if (!d) {
      d = document.createElement('div');
      d.style.cssText = 'position:absolute;pointer-events:auto;overflow:hidden';
      d.dataset.hapticHost = key;
      d.addEventListener('click', forward, { passive: true });
      layer.appendChild(d);
      hosts.set(key, d);
      haptics.attach(d);
    }
    d.style.left = (r.x * s) + 'px';
    d.style.top = (r.y * s) + 'px';
    d.style.width = (r.w * s) + 'px';
    d.style.height = (r.h * s) + 'px';
    d.style.display = 'block';
  };
  const sync = () => {
    for (const d of hosts.values()) d.style.display = 'none';
    const cw = canvas.getBoundingClientRect().width;
    const s = cw > 0 ? cw / canvas.width : 0;
    if (s > 0) {
      if (state.screen === 'title' && state.titleBox && images && !panel.isOpen) {
        const rects = {
          prompt: title.promptRect(state.titleBox),
          banner: title.bannerRect(state.titleBox),
          options: title.optionsRect(state.titleBox),
          music: title.musicRect(state.titleBox),
        };
        for (const [k, r] of Object.entries(rects)) if (r) place('t_' + k, r, s);
      } else if (state.screen === 'playing' && hud.pauseRect) {
        place('pause', hud.pauseRect, s);
      } else if (state.screen === 'paused') {
        menuButtons.forEach((b, i) => place('m' + i, b, s));
      } else if (screenButtons.length) {
        screenButtons.forEach((b, i) => place('s' + i, b, s));
      }
    }
    setTimeout(sync, 200);
  };
  sync();
}

loop.start();
// The title goes up on ITS OWN art — ~3 MB instead of the ~9.6 MB the whole
// game weighs. Everything else arrives behind it: REST while the player is
// reading the title (a run start holds on it, briefly, in the worst case),
// LATE behind that (the ride gate holds on it). One retry of the whole
// title pass before latching the error card, matching the second chance the
// old two-pass chain gave the title by re-listing it in pass 2.
loadImages({ ...TITLE_IMAGES })
  .catch(() => loadImages({ ...TITLE_IMAGES }))
  .then((first) => {
    bootPlate = first.title_noopts || first.title_base || null;
    images = first;
    showTitle();
    backgroundLoad();
    // The TIME OF DAY reload used to leave a breadcrumb here so the panel could
    // be reopened on the settings pane afterwards. There is no reload now, so
    // the panel never closed and there is nothing to restore. One stale key is
    // cleared for anyone whose last visit was on the old build and left one
    // behind — without it, their next plain refresh would pop the panel open
    // for no reason they could connect to anything.
    try { sessionStorage.removeItem('wh_reopen'); } catch (_e) {}
  })
  .catch((err) => {
    // A rejected asset load used to leave a permanently black canvas with no
    // clue why (loop.start() simply never ran). Then it painted once and was
    // instantly covered by the LOADING card. Now it sets a latch and draw()
    // owns the screen — see `bootError` at the top of this file.
    // console.error stays: on a remote report it is the only breadcrumb.
    console.error('Asset load failed:', err);
    bootError = err;
  });
