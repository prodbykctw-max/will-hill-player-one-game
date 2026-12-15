// NOTHING TAPPABLE BELOW THE VISIBLE SCREEN — every screen, every shell.
//
// Client, 2026-12-14, iPhone PWA screenshot of SHOWTIME: a dead 59pt band at
// the foot of the installed app and his RESTART plate cut off at its top edge.
// "None of my games should be cut off at the bottom."
//
// The installed-app view on iOS can come up shorter than the screen (WebKit
// standalone bug: innerHeight / visualViewport / 100dvh drop by the top inset
// and stay there). Chromium cannot launch as a home-screen app, so this drives
// the same geometry through overrides:
//   __visibleHeightOverride  the height the view really shows
//   __standaloneOverride     installed-app mode
//   __screenHeightOverride   the physical screen
// and asserts, per shell, that RESTART (ending), SKIP (credits) and every
// title control end above the visible line.
//
//   PLAYWRIGHT=... CHROMIUM=... node tools/harness/bottomsafe.mjs [--shots]
//   PLAYWRIGHT=... WEBKIT=1 node tools/harness/bottomsafe.mjs
const _pw = await import(process.env.PLAYWRIGHT);
// WEBKIT=1 runs the same checks in WebKit, the engine his iPhone uses.
const engine = process.env.WEBKIT ? (_pw.webkit || _pw.default?.webkit) : (_pw.chromium || _pw.default?.chromium);
const b = await engine.launch(process.env.WEBKIT ? {} : { executablePath: process.env.CHROMIUM });
const BASE = process.env.BASE || 'http://localhost:5199/';
const shots = process.argv.includes('--shots');
let fails = 0;
const check = (w, ok, d = '') => { if (!ok) fails++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${w}${d ? '   ' + d : ''}`); };

// name, width, screen height, visible height, standalone, indicator
const SHELLS = [
  ['iPhone 15/16 PWA, view stuck 59pt short (his screenshot)', 393, 852, 793, true, null],
  ['15 Pro Max PWA, stuck 59pt short', 430, 932, 873, true, null],
  ['iPhone 15/16 PWA, healthy + 34pt indicator', 393, 852, 852, true, 34],
  ['15 Pro Max PWA, healthy + 34pt indicator', 430, 932, 932, true, 34],
  ['Safari iPhone 15/16 (toolbar up)', 393, 659, 659, false, null],
  ['iPhone SE PWA', 375, 667, 667, true, 0],
  ['Android 412x780', 412, 780, 780, false, null],
];

for (const [name, w, scr, vis, sa, ind] of SHELLS) {
  console.log(`\n${name}  (${w}x${scr}, visible ${vis})`);
  const ctx = await b.newContext({ viewport: { width: w, height: scr }, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.addInitScript(([v, s, sc, i]) => {
    window.__visibleHeightOverride = v;
    window.__standaloneOverride = s;
    window.__screenHeightOverride = sc;
    if (i != null) window.__safeBottomOverride = i;
  }, [vis, sa, scr, ind]);
  p.on('pageerror', (e) => { fails++; console.log('  THROWN: ' + e.message); });
  await p.goto(BASE + '?tod=night', { waitUntil: 'load' });
  await p.waitForFunction(() => window.__game && window.__game.titleBox && window.__title, null, { timeout: 30000 });
  await p.waitForTimeout(800);
  const line = vis - (ind || 0);

  // TITLE — every drawn control.
  const t = await p.evaluate(() => {
    const l = window.__title.homeLayout(window.__game.titleBox);
    const low = Math.max(l.prompt.y + l.prompt.h, l.banner.y + l.banner.h,
      l.options.y + l.options.h, l.music.y + l.music.h);
    return { low, minH: Math.min(l.banner.h, l.options.h, l.music.h) };
  });
  check('title: every control above the visible line', t.low <= line + 0.5,
    `lowest edge ${Math.round(t.low)} vs line ${line}`);
  check('title: controls still tap-sized', t.minH >= 34 - 0.5, `smallest ${Math.round(t.minH)}px (titlehome's floor is 34)`);
  if (shots) await p.screenshot({ path: `/tmp/bottomsafe_${w}_${vis}_title.png` });

  // ENDING — his painted RESTART.
  await p.evaluate(() => {
    const g = window.__game;
    for (let i = 0; i < 12; i++) g.runLog.record('bag');
    g.score = 44000; g.distanceM = 2086;
    g.finalLog = g.runLog.finish();
    g.resultsShown = true;
    g.screen = 'complete';
    g.screenT = 999;
  });
  await p.waitForTimeout(700);
  const r = await p.evaluate(() => (window.__screenButtons || []).map((x) => ({ ...x, action: undefined })));
  const rs = r.find((x) => x.label === 'RESTART');
  check('ending: RESTART exists', !!rs, JSON.stringify(r.map((x) => x.label)));
  if (rs) {
    check('ending: RESTART fully above the visible line', rs.y + rs.h <= line + 0.5,
      `bottom ${Math.round(rs.y + rs.h)} vs line ${line}`);
    check('ending: RESTART not pushed off the top', rs.y > vis * 0.5, `top ${Math.round(rs.y)}`);
  }
  if (shots) await p.screenshot({ path: `/tmp/bottomsafe_${w}_${vis}_ending.png` });

  // CREDITS — SKIP.
  await p.evaluate(() => { const g = window.__game; g.screen = 'creditsRoll'; g.screenT = 60; });
  await p.waitForTimeout(400);
  const c = await p.evaluate(() => (window.__screenButtons || []).map((x) => ({ ...x, action: undefined })));
  const sk = c.find((x) => x.label === 'SKIP');
  check('credits: SKIP fully above the visible line', !!sk && sk.y + sk.h <= line + 0.5,
    sk ? `bottom ${Math.round(sk.y + sk.h)} vs line ${line}` : 'no SKIP button');
  await ctx.close();
}
await b.close();
console.log(`\n${fails ? 'FAILED: ' + fails : 'ALL PASS'}`);
process.exit(fails ? 1 : 0);
