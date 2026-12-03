import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { expectPanelLayout, expectNoPersonalDataInUrl, waitForAnimations } from './browser/fixtures.mjs';
import { expectMotionDurations, expectNoOutlineTransition } from './browser/motion-helpers.mjs';
import { expectFusionLoops } from './browser/fusion-motion-helpers.mjs';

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
  await assert.rejects(expectPanelLayout(panelPage(context, { footerHeight: 34 }).page));
});

test('layout fixture still rejects a shell header whose height is 50', async (context) => {
  await assert.rejects(expectPanelLayout(panelPage(context, { headerHeight: 50 }).page));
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
    name = 'fusion-orbit', mode = '6', level = 'full', awake = true, running = true,
    playState = running ? 'running' : 'paused', className = 'fusion-loop',
    cssAnimation = true, iterations = Infinity, duration = 120000,
    durationCss = duration / 1000 + 's', particleIndex = '0', forcedColors = false,
  } = options;
  const dom = new JSDOM('<div class="theme-root"><div data-fusion-mode><span></span></div></div>');
  context.after(() => dom.window.close());
  const { document } = dom.window;
  document.querySelector('.theme-root').dataset.motion = level;
  const root = document.querySelector('[data-fusion-mode]');
  Object.assign(root.dataset, { fusionMode: mode, fusionAwake: String(awake), fusionRunning: String(running) });
  const target = root.firstElementChild;
  target.className = className;
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } });
  document.hasFocus = () => true;
  const tokens = {
    '--fusion-breathe-duration': '9s', '--fusion-breathe-offset': '-4.5s',
    '--fusion-orbit-duration': '120s', '--fusion-pulse-duration': '2.8s',
    '--fusion-drift-base': '18s', '--fusion-drift-step': '0.9s', '--particle-index': particleIndex,
  };
  const delay = name === 'fusion-breathe-secondary' ? -4500 : 0;
  const idleStyle = {
    transitionDuration: '0s', transitionProperty: 'none', animationName: 'none',
    animationDuration: '0s', animationDelay: '0s', animationIterationCount: '1', animationPlayState: 'running',
    getPropertyValue: key => tokens[key] || '',
  };
  const targetStyle = {
    ...idleStyle, animationName: name, animationDuration: durationCss,
    animationIterationCount: iterations === Infinity ? 'infinite' : String(iterations),
    animationPlayState: playState, animationDelay: delay / 1000 + 's',
  };
  class CSSAnimation {
    constructor() {
      this.animationName = name;
      this.playState = playState;
      this.effect = {
        target, pseudoElement: null,
        getTiming: () => ({ duration, delay, iterations }),
        getComputedTiming: () => ({ endTime: iterations === Infinity ? Infinity : delay + duration * iterations }),
        getKeyframes: () => [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
      };
    }
  }
  const animation = new CSSAnimation();
  document.getAnimations = () => [cssAnimation ? animation : { ...animation }];
  const evaluate = async (callback, argument) => runInNewContext('(' + callback.toString() + ')(argument)', {
    document, argument, CSSAnimation, Element: dom.window.Element,
    matchMedia: () => ({ matches: forcedColors }),
    getComputedStyle: (element, pseudo) => element === target && !pseudo ? targetStyle : idleStyle,
  });
  const page = {
    evaluate,
    waitForFunction: async (callback, argument) => assert.equal(await evaluate(callback, argument), true),
  };
  return { page, document, target, targetStyle, animation, tokens };
}

test('animation waiter admits the intentional current-page orbit without waiting 120 seconds', async context => {
  await waitForAnimations(fusionPage(context).page);
});

test('animation waiter admits a known loop paused by the page lifetime boundary', async context => {
  await waitForAnimations(fusionPage(context, { awake: false, running: false }).page);
});

for (const [name, changes] of [
  ['an unrelated infinite CSS animation', { name: 'unrelated-loop' }],
  ['a matching name on an unrelated target', { className: 'other-target' }],
  ['a script animation with a matching name', { cssAnimation: false }],
  ['a finite paused effect with the reserved name', { iterations: 1, playState: 'paused' }],
]) {
  test('animation waiter still rejects ' + name, async context => {
    await assert.rejects(waitForAnimations(fusionPage(context, changes).page));
  });
}

for (const [name, mode, duration, particleIndex] of [
  ['fusion-breathe-primary', '1', 9000, '0'],
  ['fusion-breathe-secondary', '6', 9000, '0'],
  ['fusion-orbit', '2', 120000, '0'],
  ['fusion-pulse', '3', 2800, '0'],
  ['fusion-drift', '4', 18000, '0'],
  ['fusion-drift', '4', 35100, '19'],
]) {
  test('ambient duration oracle accepts ' + name + ' at ' + duration + 'ms', async context => {
    const snapshot = await expectFusionLoops(fusionPage(context, { name, mode, duration, particleIndex }).page);
    assert.equal(snapshot.loops.length, 1);
    assert.equal(snapshot.loops[0].duration, duration);
  });
}

for (const [name, changes] of [
  ['wrong actual duration', { duration: 120001 }],
  ['wrong CSS duration', { durationCss: '121s' }],
  ['wrong mode ownership', { mode: '1' }],
  ['static comparison still containing a loop', { mode: '0', running: false }],
  ['a paused loop while its owner is running', { playState: 'paused' }],
  ['a running loop while its owner is asleep', { awake: false, running: false, playState: 'running' }],
  ['full playback declared in reduced mode', { level: 'reduced' }],
  ['decorative playback in forced colors', { forcedColors: true }],
  ['an out-of-range particle', { name: 'fusion-drift', mode: '4', duration: 36000, particleIndex: '20' }],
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

test('ambient oracle rejects a changed secondary phase offset', async context => {
  const { page, targetStyle, animation, tokens } = fusionPage(context, { name: 'fusion-breathe-secondary', duration: 9000 });
  tokens['--fusion-breathe-offset'] = '0s';
  targetStyle.animationDelay = '0s';
  animation.effect.getTiming = () => ({ duration: 9000, delay: 0, iterations: Infinity });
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
  target.parentElement.removeAttribute('data-fusion-mode');
  await assert.rejects(waitForAnimations(page));
});

test('ambient oracle requires a real CSSAnimation for an awake declaration', async context => {
  const { page, document } = fusionPage(context);
  document.getAnimations = () => [];
  await assert.rejects(expectFusionLoops(page));
});
