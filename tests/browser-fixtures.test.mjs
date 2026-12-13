import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { mkdir, mkdtemp, readFile, rename, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { parse } from 'yaml';
import { expectPanelLayout, expectNoPersonalDataInUrl, waitForAnimations } from './browser/fixtures.mjs';
import { expectMotionDurations, expectNoOutlineTransition } from './browser/motion-helpers.mjs';
import { expectFusionLoops } from './browser/fusion-motion-helpers.mjs';
import performanceProbe from '../native/verification/workbench-performance.cjs';
import { createProfile } from '../native/verification/benchmark-profile.cjs';
import { deviceMotion } from '../native/verification/check-motion-device.cjs';

test('normal browser acceptance includes only 1x, 2x and 4x CPU tiers and CI isolates slower diagnostics', async () => {
  const original = process.env.YUNQI_BROWSER_RUN_DIRECTORY;
  try {
    const { default: normal } = await import('../playwright.config.mjs');
    const { default: observations } = await import('../playwright.motion-diagnostics.config.mjs');
    const tiers = config => config.projects.filter(p => p.testMatch === '**/motion-cpu.spec.mjs')
      .map(p => [p.metadata.cpuRate, p.metadata.motionTier]);
    assert.deepEqual(tiers(normal), [[1, 'required'], [2, 'required'], [4, 'required']]);
    assert.deepEqual(tiers(observations), [[6, 'focus'], [10, 'diagnostic'], [20, 'diagnostic']]);
    const { jobs } = parse(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'));
    const required = jobs['quality-gates'];
    assert.ok(!required['continue-on-error']);
    assert.ok(required.steps.some(s => s.run === 'pnpm test:browser' && !s['continue-on-error']));
    const separate = jobs['motion-observations'];
    assert.equal(separate['continue-on-error'], true);
    for (const command of ['pnpm test:motion:focus', 'pnpm test:motion:diagnostics']) {
      assert.ok(!required.steps.some(s => s.run?.includes(command)));
      assert.ok(separate.steps.some(s => s.run === command && s['continue-on-error'] === true));
    }
  } finally {
    if (original === undefined) delete process.env.YUNQI_BROWSER_RUN_DIRECTORY;
    else process.env.YUNQI_BROWSER_RUN_DIRECTORY = original;
  }
});

test('unthrottled device acceptance checks real intervals, all 18 scenes, the executable and run completeness', () => {
  const actions = ['openStages', 'closeStages', 'annual', 'annualBack', 'time', 'calculate', 'timeBack',
    'birth', 'form', 'firstQuestion', ...Array(7).fill('answer'), 'submit', 'review', 'reviewBack',
    ...Array(12).fill('tab'), 'collapse', 'preview', 'restore'];
  const viewport = { width: 400, height: 860 };
  const record = { mode: 'release-playwright-cdp', workload: 'workbench', executables: { rust: { sha256: 'test' } },
    runs: Array.from({ length: 5 }, (_, index) => ({
      label: 'rust', round: index + 1, exit: { code: 0, signal: null }, userAgent: 'Windows Edg/158',
      idle: { viewport }, after: { viewport },
      workbench: { memory: [{ stage: 'restored', view: { focused: true } }],
        samples: actions.map(action => ({ action, intervals: Array(30).fill(16.7), start: 100, span: 500,
          end: 600, previous: 601, events: [], processing: [], longFrames: [] })) },
    })) };
  assert.equal(deviceMotion(record, 'test').passed, true);
  assert.throws(() => deviceMotion(record, 'another'), /mismatch/);
  const samples = record.runs[0].workbench.samples;
  samples[0].intervals[0] = 60;
  assert.equal(deviceMotion(record, 'test').passed, false);
  for (const run of record.runs) run.workbench.samples[0].intervals.fill(17.8);
  assert.equal(deviceMotion(record, 'test').passed, false);
  samples.pop();
  assert.throws(() => deviceMotion(record, 'test'), /Missing windows/);
  record.runs.pop();
  assert.throws(() => deviceMotion(record, 'test'), /five independent/);
});

test('a release probe disposes only its own fresh profile and preserves its neighbours', async () => {
  const root = await mkdtemp(join(tmpdir(), 'yunqi-profile-test-'));
  const old = await createProfile(root, 1, 'old');
  const next = await createProfile(root, 1, 'rust');
  const saved = join(old.dir, 'retain.txt');
  await writeFile(saved, 'owned by the other probe');
  await assert.rejects(createProfile(root, 1, 'old'), { code: 'EEXIST' });
  await assert.rejects(createProfile(root, 1, '../old'));
  await assert.rejects(createProfile(root, 0, 'rust'));
  const nested = join(next.dir, 'Default');
  await mkdir(nested);
  await writeFile(join(nested, 'store'), 'generated');
  await next.dispose();
  assert.equal(existsSync(next.dir), false);
  assert.equal(await readFile(saved, 'utf8'), 'owned by the other probe');
  await old.dispose();
  await rmdir(root);
});

test('profile cleanup tolerates WebView2 removing its own lock after enumeration', async context => {
  const root = await mkdtemp(join(tmpdir(), 'yunqi-profile-test-'));
  const profile = await createProfile(root, 1, 'rust');
  const lock = join(profile.dir, 'lockfile');
  await writeFile(lock, 'temporary');
  const realpath = fs.realpath;
  let disappeared = false;
  context.mock.method(fs, 'realpath', async (...args) => {
    if (args[0] === lock && !disappeared) {
      await unlink(lock);
      disappeared = true;
    }
    return realpath(...args);
  });
  await profile.dispose();
  assert.equal(disappeared, true);
  assert.equal(existsSync(profile.dir), false);
  await rmdir(root);
});

test('a release probe refuses redirected or replaced profile directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'yunqi-profile-test-'));
  const profile = await createProfile(root, 1, 'rust');
  const neighbour = join(root, 'neighbour');
  await mkdir(neighbour);
  const link = join(profile.dir, 'link');
  await symlink(neighbour, link, process.platform === 'win32' ? 'junction' : 'dir');
  try {
    await assert.rejects(profile.dispose(), /link|special file/);
    assert.ok(existsSync(neighbour));
  } finally {
    await unlink(link);
  }
  const held = join(root, 'held');
  await rename(profile.dir, held);
  await mkdir(profile.dir);
  await assert.rejects(profile.dispose(), /replaced/);
  await rmdir(profile.dir);
  await rename(held, profile.dir);
  await profile.dispose();
  await rmdir(neighbour);
  await rmdir(root);
});

test('compact memory observations include 12.5 seconds and record delays without accumulating drift', async () => {
  let clock = 500;
  const timeline = await performanceProbe.compactTimeline(async () => {
    const observed = clock;
    clock += clock === 9000 ? 2450 : 120;
    return observed;
  }, () => clock, async duration => { assert.ok(duration >= 0); clock += duration; });
  assert.deepEqual(timeline.map(m => m.at), [3500, 8500, 10500, 12500, 15000, 18000, 20500, 23000, 30000]);
  assert.equal(timeline[2].elapsedMs, 10950);
  assert.equal(timeline[3].elapsedMs, 12500);
  assert.equal(timeline.at(-1).elapsedMs, 30000);
  for (const entry of timeline) assert.equal(entry.tree, entry.elapsedMs + 500);
});

test('frame budgets retain every interruption even when P95 hides a single slow frame', () => {
  const sample = (intervals, events = [], longFrames = [], processing = []) =>
    ({ action: 'tab', intervals, events, longFrames, processing });
  const frames = Array(100).fill(16.7);
  const { tab } = performanceProbe.summarize([sample(frames, [24], [], [4]), sample([52, 16], [72], [64], [39])]);
  assert.equal(tab.windows, 2);
  assert.equal(tab.interruptedWindows, 1);
  assert.equal(tab.over50, 1);
  assert.equal(tab.frames.p95, 16.7);
  assert.equal(tab.frames.max, 52);
  assert.equal(tab.observedClicks.p50, 24);
  assert.equal(tab.clickProcessing.max, 39);
  assert.equal(tab.longFrames.max, 64);
  assert.equal(tab.intervalBudget, 'FAIL');
  assert.equal(performanceProbe.summarize([sample(frames)]).tab.intervalBudget, 'PASS');
  assert.equal(performanceProbe.summarize([sample(frames)]).tab.observedClicks, null);
  assert.equal(performanceProbe.summarize([sample([...frames, 33, 33])]).tab.intervalBudget, 'FAIL');
  for (const intervals of [[], [0], [NaN], [16, -1]]) {
    assert.throws(() => performanceProbe.summarize([sample(intervals)]));
  }
  assert.throws(() => performanceProbe.summarize([]));
});

// Reuse the Workbench's existing test dependency; add no runtime dependency.
const { JSDOM } = createRequire(new URL('../apps/yunqi-workbench/package.json', import.meta.url))('jsdom');

test('M1-e keeps the full walkthrough GIF outside the repository working tree', () => {
  assert.equal(existsSync(new URL('../docs/plans/2026-11-18-motion-flows/evidence/media/M1-full-walkthrough.gif', import.meta.url)), false);
});

// Computed CSS lists: short duration lists repeat; surplus durations are ignored.
for (const [properties, durations, immediate] of [
  ['all', '0s', true],
  ['outline', '0s', true],
  ['opacity, outline-color', '0.12s, 0s', true],
  ['outline-width, outline-offset', '0ms', true],
  ['outline', '0.12s', false],
  ['all', '120ms', false],
  ['opacity, outline-color', '0s, 120ms', false],
  ['opacity, color, outline-offset', '120ms, 0s', false],
  ['opacity', '0s, 120ms', true],
]) {
  test(`focus-ring transition oracle: ${properties} / ${durations}`, () => {
    const check = () => expectNoOutlineTransition(properties, durations);
    if (immediate) check();
    else assert.throws(check, /Focus outline transitions must have zero duration/);
  });
}

test('personal-data URL oracle permits only the injected motion value, including after SPA navigation', () => {
  for (const motionMode of ['full', 'reduced', 'off', 'missing-transition']) {
    const check = query => expectNoPersonalDataInUrl({ url: () => `http://localhost/yunqi/birth${query}` }, motionMode);
    check('');
    if (motionMode === 'off') check('?motion=off');
    else assert.throws(() => check('?motion=off'));
    for (const query of ['?birthDate=1990-05-12', '?motion=off&answer=3', '?motion=full', '?motion=', '?motion=off&motion=off']) {
      assert.throws(() => check(query));
    }
  }
});

// Real DOM selectors with synthetic geometry: this verifies the fixture's
// element ownership, not CSS layout or a real browser's rendering.
function panelPage(context, { footerHeight = 36, headerHeight = 52 } = {}) {
  const dom = new JSDOM(`
    <div class="panel-shell">
      <header id="panel-header"></header>
      <div class="panel-shell__navigation"></div>
      <main style="overflow-y:auto">
        <section><header id="card-header"></header><footer id="card-footer"></footer></section>
      </main>
      <footer class="panel-shell__footer"></footer>
    </div>`);
  context.after(() => dom.window.close());
  const { document } = dom.window;
  const geometry = (selector, y, height) => {
    document.querySelector(selector).getBoundingClientRect = () => ({ x: 0, y, width: 400, height, right: 400, bottom: y + height });
  };
  geometry('.panel-shell', 0, 860);
  geometry('#panel-header', 0, headerHeight);
  geometry('.panel-shell__navigation', 52, 50);
  geometry('main', 102, 722);
  geometry('.panel-shell__footer', 824, footerHeight);
  geometry('#card-header', 200, 20);
  geometry('#card-footer', 300, 34);
  for (const [element, values] of [
    [document.querySelector('main'), { clientWidth: 368, scrollWidth: 368 }],
    [document.documentElement, { scrollWidth: 400, scrollHeight: 860 }],
  ]) for (const [property, value] of Object.entries(values)) Object.defineProperty(element, property, { value });
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } });
  document.getAnimations = () => [];
  const evaluate = async (callback, argument) => runInNewContext(`(${callback.toString()})(argument)`, {
    document, argument, innerWidth: 400, innerHeight: 860, getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    matchMedia: () => ({ matches: false }),
  });
  const page = { evaluate, waitForFunction: async (callback, argument) => assert.equal(await evaluate(callback, argument), true) };
  return { page, document };
}

test('layout fixture measures the shell footer when a card footer comes first', async (context) => {
  const { page, document } = panelPage(context);
  const layout = await expectPanelLayout(page);
  assert.equal(layout.header.height, 52);
  assert.equal(layout.footer.height, 36);
  assert.ok(document.querySelector('#card-footer'));
});

test('layout fixture still rejects a shell footer whose height is 34', async (context) => {
  await assert.rejects(expectPanelLayout(panelPage(context, { footerHeight: 34 }).page), /Expected:[^\n]*36\s*\nReceived:[^\n]*34/);
});

test('layout fixture still rejects a shell header whose height is 50', async (context) => {
  await assert.rejects(expectPanelLayout(panelPage(context, { headerHeight: 50 }).page), /Expected:[^\n]*52\s*\nReceived:[^\n]*50/);
});

// Synthetic loading sequence only: reproduces an early measurement mismatch,
// not the unconfirmed cause of Vite's initial stylesheet timing.
test('layout fixture retries the complete measurement until all original expectations hold', async (context) => {
  const { page } = panelPage(context);
  let reads = 0;
  const loadingPage = { ...page, evaluate: async (callback, argument) => {
    const layout = await page.evaluate(callback, argument);
    if (!layout?.panel) return layout;
    reads += 1;
    if (reads === 1) return { ...layout, panel: { ...layout.panel, width: 384 }, documentHeight: 876 };
    if (reads === 2) return { ...layout, documentHeight: 876 };
    return layout;
  } };
  const layout = await expectPanelLayout(loadingPage);
  assert.ok(reads >= 3);
  assert.equal(layout.panel.width, 400);
  assert.equal(layout.documentHeight, 860);
});

// Synthetic animation objects test the acceptance oracle, not rendering speed.
function fusionPage(context, options = {}) {
  const {
    name = 'fusion-orbit', level = 'full', awake = true, running = true,
    playState = running ? 'running' : 'paused', className = 'fusion-orbit fusion-loop',
    cssAnimation = true, iterations = Infinity, duration = 120000,
    durationCss = duration / 1000 + 's', forcedColors = false,
  } = options;
  const dom = new JSDOM('<div class="theme-root"><div data-current-fusion><span></span></div></div>');
  context.after(() => dom.window.close());
  const { document } = dom.window;
  document.querySelector('.theme-root').dataset.motion = level;
  const root = document.querySelector('[data-current-fusion]');
  Object.assign(root.dataset, { fusionAwake: String(awake), fusionRunning: String(running) });
  const target = root.firstElementChild;
  target.className = className;
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } });
  document.hasFocus = () => true;
  const tokens = {
    '--fusion-orbit-duration': '120s', '--fusion-pulse-duration': '2.8s',
  };
  const idleStyle = {
    transitionDuration: '0s', transitionProperty: 'none', animationName: 'none',
    animationDuration: '0s', animationDelay: '0s', animationIterationCount: '1', animationPlayState: 'running',
    getPropertyValue: key => tokens[key] || '',
  };
  const targetStyle = {
    ...idleStyle, animationName: name, animationDuration: durationCss,
    animationIterationCount: iterations === Infinity ? 'infinite' : String(iterations),
    animationPlayState: playState,
  };
  class CSSAnimation {
    constructor() {
      this.animationName = name;
      this.playState = playState;
      this.effect = {
        target, pseudoElement: null,
        getTiming: () => ({ duration, delay: 0, iterations }),
        getComputedTiming: () => ({ endTime: iterations === Infinity ? Infinity : duration * iterations }),
        getKeyframes: () => [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
      };
    }
  }
  const animation = new CSSAnimation();
  document.getAnimations = () => [cssAnimation ? animation : { ...animation }];
  const evaluate = async (callback, argument) => runInNewContext('(' + callback.toString() + ')(argument)', {
    document, argument, CSSAnimation, Element: dom.window.Element,
    matchMedia: query => ({ matches: forcedColors && query === '(forced-colors: active)' }),
    getComputedStyle: (element, pseudo) => element === target && !pseudo ? targetStyle : idleStyle,
  });
  const page = {
    evaluate,
    waitForFunction: async (callback, argument) => assert.equal(await evaluate(callback, argument), true),
  };
  return { page, document, target, targetStyle, tokens };
}

test('animation waiter admits the intentional current-page orbit without waiting 120 seconds', async context => {
  await waitForAnimations(fusionPage(context).page);
});

test('animation waiter admits a known loop paused by the page lifetime boundary', async context => {
  await waitForAnimations(fusionPage(context, { awake: false, running: false }).page);
});

for (const [name, changes] of [
  ['an unrelated infinite CSS animation', { name: 'unrelated-loop' }],
  ['the retired diffuse glow loop', { name: 'fusion-breathe-primary', duration: 9000 }],
  ['a matching name on an unrelated target', { className: 'other-target' }],
  ['a script animation with a matching name', { cssAnimation: false }],
  ['a finite paused effect with the reserved name', { iterations: 1, playState: 'paused' }],
]) {
  test('animation waiter still rejects ' + name, async context => {
    await assert.rejects(waitForAnimations(fusionPage(context, changes).page));
  });
}

for (const [name, duration, targetClass] of [
  ['fusion-orbit', 120000, 'fusion-orbit'],
  ['fusion-pulse', 2800, 'fusion-progress-pulse'],
  ['fusion-pulse', 2800, 'fusion-live-halo'],
]) {
  test('ambient duration oracle accepts ' + name + ' on ' + targetClass, async context => {
    const snapshot = await expectFusionLoops(fusionPage(context, { name, duration, className: targetClass + ' fusion-loop' }).page);
    assert.equal(snapshot.loops.length, 1);
    assert.equal(snapshot.loops[0].duration, duration);
  });
}

for (const [name, duration, targetClass] of [
  ['fusion-pulse', 2800, 'fusion-orbit'],
  ['fusion-orbit', 120000, 'fusion-progress-pulse'],
  ['fusion-orbit', 120000, 'fusion-live-halo'],
]) {
  test('ambient oracle rejects the swapped target ' + name + ' on ' + targetClass, async context => {
    const { page } = fusionPage(context, { name, duration, className: targetClass + ' fusion-loop' });
    await assert.rejects(expectFusionLoops(page), /unapproved animation target/);
    await assert.rejects(waitForAnimations(page));
  });
}

for (const [name, changes] of [
  ['wrong actual duration', { duration: 120001 }],
  ['wrong CSS duration', { durationCss: '121s' }],
  ['a paused loop while its owner is running', { playState: 'paused' }],
  ['a running loop while its owner is asleep', { awake: false, running: false, playState: 'running' }],
  ['full playback declared in reduced mode', { level: 'reduced' }],
  ['decorative playback in forced colors', { forcedColors: true }],
]) {
  test('ambient duration oracle rejects ' + name, async context => {
    await assert.rejects(expectFusionLoops(fusionPage(context, changes).page));
  });
}

test('ambient oracle rejects changed tokens even if CSS and animation agree with each other', async context => {
  const { page, tokens } = fusionPage(context, { duration: 121000 });
  tokens['--fusion-orbit-duration'] = '121s';
  await assert.rejects(expectFusionLoops(page));
});

test('the finite-animation budget remains unchanged beside approved loops', async context => {
  const loop = await expectMotionDurations(fusionPage(context).page);
  assert.equal(loop.maximum, 0);
  assert.equal(loop.maximumEnd, 0);
  assert.equal(loop.fusionLoops.loops[0].duration, 120000);

  const ordinary = { name: 'ordinary-entry', className: 'other-target', iterations: 1, playState: 'finished' };
  const finite = await expectMotionDurations(fusionPage(context, { ...ordinary, duration: 250 }).page);
  assert.equal(finite.maximum, 250);
  assert.equal(finite.maximumEnd, 250);
  await assert.rejects(expectMotionDurations(fusionPage(context, { ...ordinary, duration: 321 }).page));
  await assert.rejects(expectMotionDurations(fusionPage(context, { className: 'other-target' }).page));
});

test('reduced and off may retain only the explicitly paused ambient loops', async context => {
  for (const level of ['reduced', 'off']) {
    const snapshot = await expectMotionDurations(fusionPage(context, { level, running: false }).page);
    assert.equal(snapshot.maximum, 0);
    assert.equal(snapshot.fusionLoops.loops[0].playState, 'paused');
  }
});

test('forced colors removes loops while leaving their marked static elements readable', async context => {
  const { page, document, targetStyle } = fusionPage(context, { level: 'off', running: false, forcedColors: true });
  document.getAnimations = () => [];
  targetStyle.animationName = 'none';
  targetStyle.animationDuration = '0s';
  const snapshot = await expectFusionLoops(page);
  assert.equal(snapshot.loops.length, 0);
  assert.equal(snapshot.declarations.length, 1);
});

test('animation waiter does not accept a reserved loop outside its owning scope', async context => {
  const { page, target } = fusionPage(context);
  target.parentElement.removeAttribute('data-current-fusion');
  await assert.rejects(waitForAnimations(page));
});

test('ambient oracle requires a real CSSAnimation for an awake declaration', async context => {
  const { page, document } = fusionPage(context);
  document.getAnimations = () => [];
  await assert.rejects(expectFusionLoops(page));
});
