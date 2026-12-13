import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';
import { ambientLoopRules, expectFusionLoops } from './fusion-motion-helpers.mjs';

// Geometry and state use the real page immediately before capture. Pixels use
// the production fallback and optimized pictures in this same browser run.
// The probe keeps shadow roots closed and never reads containment markers.
async function installPaintProbe(page, mode) {
  await page.evaluate(mode => {
    const roots = new WeakMap();
    const attach = Element.prototype.attachShadow;
    const supports = CSS.supports;
    const nativeSupportsHidden = supports.call(CSS, 'content-visibility', 'hidden');
    const supportChecks = [];
    CSS.supports = function (...args) {
      if (args.length === 2 && args[0] === 'content-visibility' && args[1] === 'hidden') {
        const result = mode === 'fallback' ? false : supports.apply(CSS, args);
        supportChecks.push({ args, result });
        return result;
      }
      return supports.apply(CSS, args);
    };
    Element.prototype.attachShadow = function (options) {
      const root = attach.call(this, options);
      if (this.hasAttribute('data-motion-picture')) roots.set(this, root);
      return root;
    };
    const rect = value => ({ x: value.x, y: value.y, width: value.width, height: value.height });
    const path = (node, root) => {
      const indexes = [];
      for (let child = node; child !== root; child = child.parentNode) {
        indexes.push([...child.parentNode.childNodes].indexOf(child));
      }
      return indexes.reverse();
    };
    const at = (root, indexes) => indexes.reduce((node, index) => node?.childNodes[index], root);
    const clippedLines = (node, viewport) => {
      const bounds = { left: viewport.x, top: viewport.y, right: viewport.x + viewport.width, bottom: viewport.y + viewport.height };
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const css = getComputedStyle(parent);
        const box = parent.getBoundingClientRect();
        if (/(auto|scroll|hidden|clip)/.test(css.overflowX)) {
          bounds.left = Math.max(bounds.left, box.left + parent.clientLeft);
          bounds.right = Math.min(bounds.right, box.left + parent.clientLeft + parent.clientWidth);
        }
        if (/(auto|scroll|hidden|clip)/.test(css.overflowY)) {
          bounds.top = Math.max(bounds.top, box.top + parent.clientTop);
          bounds.bottom = Math.min(bounds.bottom, box.top + parent.clientTop + parent.clientHeight);
        }
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].filter(box => box.width > 0 && box.height > 0 &&
        box.right > bounds.left && box.left < bounds.right && box.bottom > bounds.top && box.top < bounds.bottom).map(rect);
    };
    const state = (root, original) => original.map(entry => {
      const node = at(root, entry.path);
      if (!node) return { path: entry.path, missing: true };
      return { path: entry.path, tag: node.tagName, value: node.value ?? null,
        checked: node.checked ?? null, indeterminate: node.indeterminate ?? null,
        open: node instanceof HTMLDetailsElement ? node.open : null,
        canvas: node instanceof HTMLCanvasElement ? node.toDataURL() : null };
    });
    const inHiddenClosedBody = node => {
      for (let child = node, parent = node.parentElement; parent;
        child = parent, parent = parent.parentElement) {
        if (!(parent instanceof HTMLDetailsElement) || parent.open) continue;
        // Preserve the first direct summary and its descendants, including controls.
        if (child === parent.querySelector(':scope > summary')) continue;
        if (getComputedStyle(parent, '::details-content').contentVisibility === 'hidden') return true;
      }
      return false;
    };
    const disclosureState = (root, original) => original.map(entry => {
      const node = at(root, entry.path);
      if (!node) return { path: entry.path, missing: true };
      const css = getComputedStyle(node, '::details-content');
      return { path: entry.path, box: rect(node.getBoundingClientRect()), blockSize: css.blockSize,
        opacity: css.opacity, contentVisibility: css.contentVisibility };
    });
    const probe = window.outgoingLayoutProbe = { held: null, armTime: null, frames: [], source: null,
      mode, nativeSupportsHidden, supportChecks };
    const controlledDecorations = new Set();
    probe.holdDecorations = () => {
      const nodes = document.querySelectorAll('.panel-back-to-top__wave, .fusion-annual-aura > .fusion-loop');
      for (const node of nodes) {
        for (const animation of node.getAnimations()) {
          if (!(animation instanceof CSSAnimation) || animation.effect.getTiming().iterations !== Infinity) continue;
          if (animation.playState !== 'running' && !controlledDecorations.has(animation)) continue;
          animation.pause();
          animation.currentTime = Number(animation.effect.getTiming().duration) / 4;
          controlledDecorations.add(animation);
        }
      }
      return controlledDecorations.size > 0;
    };
    probe.releaseDecorations = () => {
      for (const animation of controlledDecorations) if (animation.playState === 'paused') animation.play();
      controlledDecorations.clear();
    };
    probe.liveControls = () => {
      const root = document.querySelector('.theme-root');
      const controls = [...root.querySelectorAll('input, textarea, select, details, canvas')]
        .map(node => ({ path: path(node, root) }));
      return state(root, controls);
    };
    probe.capture = () => {
      const root = document.querySelector('.theme-root');
      const main = root.querySelector('main');
      const box = main.getBoundingClientRect();
      const x = Math.ceil(Math.max(0, box.left));
      const y = Math.ceil(Math.max(0, box.top + (parseFloat(getComputedStyle(main).scrollPaddingTop) || 0)));
      const clip = { x, y, width: Math.floor(Math.min(innerWidth, box.right)) - x,
        height: Math.floor(Math.min(innerHeight, box.bottom)) - y };
      const lines = [];
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (!node.textContent.trim() || parent.closest('[hidden], .visually-hidden, script, style, option') ||
          !parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
        const boxes = clippedLines(node, clip);
        if (boxes.length) lines.push({ path: path(node, root), text: node.textContent, boxes });
      }
      const scrolls = [...root.querySelectorAll('main, [data-panel-scroll]')]
        .filter(node => !node.closest('[hidden]') && node.checkVisibility({ checkVisibilityCSS: true }))
        .filter(node => {
          const box = node.getBoundingClientRect();
          return box.right > clip.x && box.left < clip.x + clip.width && box.bottom > clip.y && box.top < clip.y + clip.height;
        })
        .map(node => ({ path: path(node, root), top: node.scrollTop, left: node.scrollLeft,
          width: node.clientWidth, height: node.clientHeight, box: rect(node.getBoundingClientRect()) }));
      const controls = [...root.querySelectorAll('input, textarea, select, details, canvas')]
        .filter(node => !node.closest('.retained-session[hidden]') && !inHiddenClosedBody(node))
        .map(node => ({ path: path(node, root) }));
      const disclosures = [...main.querySelectorAll('details')]
        .filter(node => !node.closest('[hidden]') && node.checkVisibility({ checkVisibilityCSS: true }))
        .filter(node => {
          const box = node.getBoundingClientRect();
          return box.right > clip.x && box.left < clip.x + clip.width && box.bottom > clip.y && box.top < clip.y + clip.height;
        }).map(node => ({ path: path(node, root) }));
      probe.source = { clip, lines, scrolls, controls: state(root, controls),
        disclosures: disclosureState(root, disclosures), theme: root.dataset.theme };
      return probe.source;
    };
    probe.frame = () => {
      const { held, source } = probe;
      const root = held?.shadow.querySelector('.theme-root');
      return { connected: Boolean(held?.host.isConnected), closed: held?.picture.shadowRoot === null,
        clip: held ? getComputedStyle(held.picture).clipPath : null,
        time: held?.animation.currentTime,
        lines: root ? source.lines.map(entry => {
          const node = at(root, entry.path);
          return { path: entry.path, text: node?.textContent ?? null, boxes: node ? clippedLines(node, source.clip) : [] };
        }) : [],
        scrolls: root ? source.scrolls.map(entry => {
          const node = at(root, entry.path);
          return node ? { path: entry.path, top: node.scrollTop, left: node.scrollLeft,
            width: node.clientWidth, height: node.clientHeight, box: rect(node.getBoundingClientRect()) } : { missing: true };
        }) : [], controls: root ? state(root, source.controls) : [],
        disclosures: root ? disclosureState(root, source.disclosures) : [] };
    };
    probe.arm = time => { probe.held = null; probe.armTime = time; probe.frames = []; };
    const observer = new MutationObserver(() => {
      if (probe.armTime === null || document.documentElement.dataset.motionPhase !== 'playing') return;
      const animation = document.getAnimations().find(value => value.animationName === 'theme-circle-reveal');
      if (!animation) return;
      const picture = animation.effect.target;
      const shadow = roots.get(picture);
      if (!shadow) throw new Error('The real closed outgoing picture was not observed');
      animation.pause();
      animation.currentTime = probe.armTime;
      probe.armTime = null;
      probe.held = { animation, picture, host: picture.parentElement, shadow };
      const held = probe.held;
      const frame = () => {
        if (probe.held !== held || !held.host.isConnected) return;
        probe.frames.push(probe.frame());
        if (probe.frames.length < 6) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase', 'data-theme-reveal'] });
    probe.restore = () => {
      observer.disconnect();
      Element.prototype.attachShadow = attach;
      CSS.supports = supports;
      if (probe.held?.animation.playState === 'paused') probe.held.animation.play();
      probe.releaseDecorations();
    };
  }, mode);
  if (mode !== 'immediate') {
    expect(await page.evaluate(() => window.outgoingLayoutProbe.nativeSupportsHidden),
      'This comparison exercises both supported containment and its production fallback').toBe(true);
  }
}

async function twoFrames(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function themeClick(page) {
  const button = await page.locator('[data-theme-toggle]').boundingBox();
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
}

async function focusThemeWithoutScrolling(page) {
  const box = await page.locator('[data-theme-toggle]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('[data-theme-toggle]').evaluate(button => button.focus({ preventScroll: true }));
  await twoFrames(page);
}

const captureModes = motionMode => motionMode === 'full' ? ['fallback', 'optimized'] : ['immediate'];

function compareProductionPictures(comparison, name, capture) {
  if (comparison.mode === 'fallback') {
    comparison.references.set(name, capture);
    return;
  }
  const reference = comparison.references.get(name);
  expect(reference, `The same-run production fallback exists for ${name}`).toBeDefined();
  expect(capture.source).toEqual(reference.source);
  expect(capture.before.equals(reference.before), 'Both paths begin with exactly the same real live pixels').toBe(true);
  expect(capture.outgoing.equals(reference.outgoing), 'Optimized paint exactly matches the production fallback in this browser').toBe(true);
}

async function expectLiveControlsUnchanged(page, testInfo, label, before) {
  const after = await page.evaluate(() => window.outgoingLayoutProbe.liveControls());
  await testInfo.attach(`${label}-live-controls`, {
    body: JSON.stringify({ before, after }, null, 2), contentType: 'application/json',
  });
  expect(after, 'Decorative capture preserves all real live control state').toEqual(before);
}

async function settlePartialDisclosureScrollPaint(page, testInfo, comparison, timeline, native, time, opening) {
  const nativeFrame = () => Promise.all([...native].sort((a, b) => a.name.localeCompare(b.name)).map(async animation => ({
    name: animation.name,
    currentTime: (await timeline.send('Animation.getCurrentTime', { id: animation.id })).currentTime,
  })));
  const inspect = finish => {
    const main = document.querySelector('main');
    const shell = main?.parentElement;
    const backToTop = shell?.querySelector(':scope > .panel-back-to-top');
    const footer = shell?.querySelector(':scope > .panel-shell__footer');
    const details = main?.querySelector('.current-all-stages');
    const chevron = details?.querySelector(':scope > summary .current-more__chevron');
    if (!main || !shell || !backToTop || !footer || !details || !chevron) {
      throw new Error('The partial-disclosure paint precondition requires its real scroll controls');
    }
    const box = node => {
      const value = node.getBoundingClientRect();
      return { x: value.x, y: value.y, width: value.width, height: value.height };
    };
    const detailStyle = getComputedStyle(details, '::details-content');
    const chevronStyle = getComputedStyle(chevron);
    const state = {
      controller: {
        visible: backToTop.hasAttribute('data-visible'), inert: backToTop.hasAttribute('inert'),
        highWater: backToTop.hasAttribute('data-high-water'), returning: backToTop.hasAttribute('data-returning'),
        waterOffset: backToTop.style.getPropertyValue('--water-offset'),
        footerHidden: shell.hasAttribute('data-footer-hidden'), footerInert: footer.hasAttribute('inert'),
        headerGlass: shell.hasAttribute('data-header-glass'), clearance: main.hasAttribute('data-back-to-top-clearance'),
        scrollTop: main.scrollTop, scrollHeight: main.scrollHeight, clientHeight: main.clientHeight,
      },
      disclosure: { height: parseFloat(detailStyle.blockSize), opacity: parseFloat(detailStyle.opacity),
        actualHeight: details.getBoundingClientRect().height },
      chevron: { transform: chevronStyle.transform, opacity: chevronStyle.opacity, color: chevronStyle.color, box: box(chevron) },
    };
    const transitions = document.getAnimations().filter(animation => animation instanceof CSSTransition &&
      animation.effect?.target instanceof Element &&
      (backToTop.contains(animation.effect.target) || animation.effect.target === footer));
    const describe = animation => ({
      target: animation.effect.target === footer ? 'footer' : animation.effect.target.getAttribute('class'),
      property: animation.transitionProperty, currentTime: animation.currentTime,
      endTime: animation.effect.getComputedTiming().endTime, playState: animation.playState,
    });
    const before = transitions.map(describe);
    const pending = transitions.filter(animation => animation.playState !== 'finished');
    if (finish) {
      if (pending.some(animation => !Number.isFinite(animation.effect.getComputedTiming().endTime))) {
        throw new Error('A scroll-decoration transition has no finite completion time');
      }
      // Settle only scroll decorations; the native disclosure and its chevron stay at the sampled frame.
      for (const animation of pending) animation.finish();
    }
    return { ...state, transitions: before, completed: finish ? pending.map(describe) : [] };
  };
  // Scroll and focus can enqueue controller work independently of the paused document timeline.
  await twoFrames(page);
  const nativeBefore = await nativeFrame();
  // A footer transition resizes the scrollport. Let the scroll controller see
  // the final size before settling its paint at the held disclosure frame.
  await page.locator('#yunqi-panel > .panel-shell__footer').evaluate(footer => {
    for (const animation of footer.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish();
    }
  });
  await twoFrames(page);
  const before = await page.evaluate(inspect, true);
  await twoFrames(page);
  const after = await page.evaluate(inspect, false);
  const nativeAfter = await nativeFrame();
  await testInfo.attach(comparison.mode + '-opening-disclosure-scroll-paint', {
    body: JSON.stringify({ requestedTime: time, nativeBefore, nativeAfter, before, after }, null, 2),
    contentType: 'application/json',
  });
  expect(before.controller.visible).toBe(true);
  expect(before.controller.footerHidden).toBe(true);
  expect(after.transitions.filter(animation => animation.playState !== 'finished'),
    'No new or unfinished scroll-decoration transition remains after the precondition').toEqual([]);
  for (const animation of before.completed) {
    expect(animation.playState).toBe('finished');
    expect(animation.currentTime).toBeCloseTo(animation.endTime, 6);
  }
  expect(after.controller, 'Settling paint does not change the final scroll controller state').toEqual(before.controller);
  expect(before.disclosure).toEqual(opening);
  expect(after.disclosure).toEqual(before.disclosure);
  expect(after.chevron).toEqual(before.chevron);
  expect(nativeAfter, 'The native disclosure stays at the original partial frame').toEqual(nativeBefore);
  for (const animation of nativeAfter) expect(animation.currentTime).toBeCloseTo(time, 6);
  const key = 'opening-disclosure-scroll-controller';
  if (comparison.mode === 'fallback') comparison.references.set(key, after.controller);
  else expect(after.controller, 'Both capture paths have identical final controller inputs').toEqual(comparison.references.get(key));
}

async function expectCompleteOldPaint(page, motionMode, testInfo, name, comparison, prepareCapture) {
  const label = `${comparison.mode}-${name}`;
  await focusThemeWithoutScrolling(page);
  // Sample the same phase of the live decorations in both pixel-exact captures.
  if (await page.evaluate(() => window.outgoingLayoutProbe.holdDecorations())) await twoFrames(page);
  if (prepareCapture) await prepareCapture();
  const { source, liveControlsBefore } = await page.evaluate(() => ({
    source: window.outgoingLayoutProbe.capture(),
    liveControlsBefore: window.outgoingLayoutProbe.liveControls(),
  }));
  expect(source.clip.width).toBeGreaterThan(250);
  expect(source.clip.height).toBeGreaterThan(200);
  expect(source.lines.length, 'The pixel oracle contains real reading text').toBeGreaterThan(5);
  const before = await page.screenshot({ clip: source.clip, scale: 'css', animations: 'allow' });
  await testInfo.attach(`${label}-live-before`, { body: before, contentType: 'image/png' });
  if (motionMode === 'full') await page.evaluate(() => window.outgoingLayoutProbe.arm(0));
  await themeClick(page);
  if (motionMode !== 'full') {
    await waitForAnimations(page);
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
    const after = await page.evaluate(() => window.outgoingLayoutProbe.capture());
    expect(after.scrolls).toEqual(source.scrolls);
    expect(after.controls).toEqual(source.controls);
    await testInfo.attach(`${label}-immediate-state`, { body: JSON.stringify({ source, after }, null, 2), contentType: 'application/json' });
    await expectLiveControlsUnchanged(page, testInfo, label, liveControlsBefore);
    return;
  }
  await page.waitForFunction(() => window.outgoingLayoutProbe.held);
  await page.waitForFunction(() => window.outgoingLayoutProbe.frames.length === 6);
  const frames = await page.evaluate(() => window.outgoingLayoutProbe.frames);
  const capability = await page.evaluate(() => ({ mode: window.outgoingLayoutProbe.mode,
    nativeSupportsHidden: window.outgoingLayoutProbe.nativeSupportsHidden, checks: window.outgoingLayoutProbe.supportChecks }));
  await testInfo.attach(`${label}-frames`, { body: JSON.stringify({ source, frames, capability }, null, 2), contentType: 'application/json' });
  const outgoing = await page.screenshot({ clip: source.clip, scale: 'css', animations: 'allow' });
  await page.evaluate(() => window.outgoingLayoutProbe.releaseDecorations());
  await testInfo.attach(`${label}-outgoing`, { body: outgoing, contentType: 'image/png' });
  await expectLiveControlsUnchanged(page, testInfo, label, liveControlsBefore);
  expect(capability.checks.length, 'The production capability gate was exercised').toBeGreaterThan(0);
  expect(capability.checks.every(check => check.result === (comparison.mode === 'optimized'))).toBe(true);
  for (const frame of frames) {
    expect(frame.connected).toBe(true);
    expect(frame.closed).toBe(true);
    expect(frame.lines).toEqual(source.lines);
    expect(frame.scrolls).toEqual(source.scrolls);
    expect(frame.controls).toEqual(source.controls);
    expect(frame.disclosures).toEqual(source.disclosures);
  }
  compareProductionPictures(comparison, name, { source, before, outgoing });
}

async function expectWheelInterruption(page, scroller, motionMode, testInfo, name, comparison) {
  const before = await scroller.evaluate(node => node.scrollTop);
  const box = await scroller.boundingBox();
  await page.mouse.move(box.x + box.width / 2, Math.min(box.y + box.height / 2, box.y + 180));
  await page.mouse.wheel(0, 97);
  await expect.poll(() => scroller.evaluate(node => node.scrollTop)).toBeGreaterThan(before);
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  // Lenis drives an independent rAF loop. Production releases/destroys its
  // wrapper after natural completion, removing lenis and lenis-* classes.
  // Observe that completion before counting four stable reading frames.
  await scroller.evaluate(target => {
    const state = window.outgoingWheelStability = { frames: [], consecutive: 0, done: false, frame: 0 };
    state.stop = () => cancelAnimationFrame(state.frame);
    state.start = () => {
      const read = node => {
        if (!node) return { connected: false, lenisClasses: [] };
        const box = node.getBoundingClientRect();
        return { connected: node.isConnected, top: node.scrollTop, left: node.scrollLeft,
          max: Math.max(0, node.scrollHeight - node.clientHeight), scrollHeight: node.scrollHeight,
          scrollWidth: node.scrollWidth, clientHeight: node.clientHeight, clientWidth: node.clientWidth,
          lenisClasses: [...node.classList].filter(name => name === 'lenis' || name.startsWith('lenis-')).sort(),
          box: { x: box.x, y: box.y, width: box.width, height: box.height } };
      };
      const sample = at => {
        const geometry = { main: read(document.querySelector('main')), target: read(target) };
        const previous = state.frames.at(-1)?.geometry;
        const complete = geometry.main.lenisClasses.length === 0 && geometry.target.lenisClasses.length === 0;
        state.consecutive = complete ? (JSON.stringify(geometry) === JSON.stringify(previous) ? state.consecutive + 1 : 1) : 0;
        state.frames.push({ at, complete, geometry });
        state.done = geometry.main.connected && geometry.target.connected && state.consecutive >= 4;
        if (!state.done) state.frame = requestAnimationFrame(sample);
      };
      state.frame = requestAnimationFrame(sample);
    };
  });
  let stability;
  try {
    await waitForAnimations(page);
    await page.evaluate(() => window.outgoingWheelStability.start());
    await page.waitForFunction(() => window.outgoingWheelStability.done);
  } finally {
    stability = await page.evaluate(() => {
      const state = window.outgoingWheelStability;
      state.stop();
      const result = { completion: 'Natural Lenis wrapper class removal; no added cancellation input',
        consecutive: state.consecutive, done: state.done, frames: state.frames };
      delete window.outgoingWheelStability;
      return result;
    });
    await testInfo.attach(`${comparison.mode}-${name}-wheel-stability`, {
      body: JSON.stringify(stability, null, 2), contentType: 'application/json',
    });
  }
  expect(stability.consecutive).toBeGreaterThanOrEqual(4);
  // The second copy must use the newly scrolled document, not the first image.
  await expectCompleteOldPaint(page, motionMode, testInfo, name, comparison);
}

async function expectReversalPixels(page, testInfo, comparison) {
  // The preceding wheel case switched dark -> light. Advance that real circle
  // until a substantial light reading region is exposed, then reverse it.
  const region = await page.evaluate(() => {
    const probe = window.outgoingLayoutProbe;
    const animation = probe.held.animation;
    animation.currentTime = Number(animation.effect.getTiming().duration) * 0.75;
    const clip = getComputedStyle(probe.held.picture).clipPath;
    const match = clip.match(/circle\(([-.\d]+)px/);
    if (!match) throw new Error(`Expected the dark-to-light circle, got ${clip}`);
    const radius = Number(match[1]);
    const button = document.querySelector('[data-theme-toggle]').getBoundingClientRect();
    const source = probe.source.clip;
    // This strip lies wholly outside the circle, so no antialiased edge is
    // compared. Pixel equality remains exact; no diff threshold is applied.
    const y = Math.max(source.y, Math.ceil(button.y + button.height / 2 + radius + 2));
    return { clip: { x: source.x, y, width: source.width, height: source.y + source.height - y }, radius };
  });
  expect(region.clip.height, 'Reversal oracle includes a substantial real text region').toBeGreaterThan(120);
  if (await page.evaluate(() => window.outgoingLayoutProbe.holdDecorations())) await twoFrames(page);
  const before = await page.screenshot({ clip: region.clip, scale: 'css', animations: 'allow' });
  const { geometry, liveControlsBefore } = await page.evaluate(() => ({
    geometry: window.outgoingLayoutProbe.frame(),
    liveControlsBefore: window.outgoingLayoutProbe.liveControls(),
  }));
  await page.evaluate(() => window.outgoingLayoutProbe.arm(0));
  await themeClick(page);
  await page.waitForFunction(() => window.outgoingLayoutProbe.held);
  await twoFrames(page);
  const after = await page.screenshot({ clip: region.clip, scale: 'css', animations: 'allow' });
  await page.evaluate(() => window.outgoingLayoutProbe.releaseDecorations());
  const reversed = await page.evaluate(() => window.outgoingLayoutProbe.frame());
  await testInfo.attach(`${comparison.mode}-reversal-visible-before`, { body: before, contentType: 'image/png' });
  await testInfo.attach(`${comparison.mode}-reversal-visible-after`, { body: after, contentType: 'image/png' });
  await testInfo.attach(`${comparison.mode}-reversal-geometry`, { body: JSON.stringify({ region, geometry, reversed }, null, 2), contentType: 'application/json' });
  await expectLiveControlsUnchanged(page, testInfo, `${comparison.mode}-reversal`, liveControlsBefore);
  expect(reversed.lines).toEqual(geometry.lines);
  expect(reversed.scrolls).toEqual(geometry.scrolls);
  expect(reversed.controls).toEqual(geometry.controls);
  expect(reversed.disclosures).toEqual(geometry.disclosures);
  expect(reversed.closed).toBe(true);
  compareProductionPictures(comparison, 'reversal', { source: { region, geometry, reversed }, before, outgoing: after });
}

for (const viewport of [{ width: 400, height: 640 }, { width: 1366, height: 900 }]) {
  test(`deep main paint survives capture, wheel interruption and reversal at ${viewport.width}x${viewport.height}`, async ({ page, motionMode }, testInfo) => {
    await page.setViewportSize(viewport);
    const references = new Map();
    for (const mode of captureModes(motionMode)) {
      const comparison = { mode, references };
      await loadCurrent(page);
      await waitForAnimations(page);
      if (await page.locator('.theme-root').getAttribute('data-theme') !== 'light') {
        await themeClick(page); await waitForAnimations(page);
      }
      await page.locator('.current-all-stages > summary').click();
      await expect(page.locator('.current-all-stages')).toHaveAttribute('open', '');
      await waitForAnimations(page);
      const main = page.getByRole('main');
      const depth = await main.evaluate(node => {
        node.scrollTop = (node.scrollHeight - node.clientHeight) * 0.52;
        return node.scrollTop;
      });
      expect(depth).toBeGreaterThan(200);
      await twoFrames(page);
      // Scrolling can make a stage visible and start its marker transition
      // after the earlier idle wait. Finish that real paint before pairing.
      await waitForAnimations(page);
      await expectFusionLoops(page, testInfo, mode + '-deep-main-ambient-loops');
      const settledPaint = await page.evaluate(({ loopRules }) => {
        // Same strict identity gate as waitForAnimations; unknown paused or
        // infinite effects remain part of the unfinished-paint assertion.
        const approvedLoop = animation => animation instanceof CSSAnimation &&
          animation.effect?.target instanceof Element && !animation.effect.pseudoElement &&
          Object.hasOwn(loopRules, animation.animationName) && animation.effect.target.matches(loopRules[animation.animationName].selector) &&
          animation.effect.getTiming().iterations === Infinity && animation.effect.getTiming().duration === loopRules[animation.animationName].duration;
        const properties = ['background-color', 'background-image', 'background-size', 'background-position',
          'background-blend-mode', 'opacity', 'filter', 'backdrop-filter', 'transform',
          'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing'];
        const describe = node => {
          const box = node.getBoundingClientRect(), style = getComputedStyle(node);
          return { box: { x: box.x, y: box.y, width: box.width, height: box.height },
            styles: Object.fromEntries(properties.map(name => [name, style.getPropertyValue(name)])) };
        };
        return { at: performance.now(), paint: {
          viewport: { width: innerWidth, height: innerHeight, devicePixelRatio, hidden: document.hidden },
          fontsStatus: document.fonts.status,
          backgrounds: ['.theme-root', '.panel-viewport', '.panel-shell.jade-surface', 'main'].map(selector => {
            const node = document.querySelector(selector);
            return { selector, ...(node ? describe(node) : { missing: true }) };
          }),
          markers: [...document.querySelectorAll('.current-stage-marker[data-marked]')].map(node => {
            const { backgroundImage, clipPath, transform } = getComputedStyle(node, '::before');
            return { text: node.textContent, ...describe(node), markerPaint: { backgroundImage, clipPath, transform } };
          }),
          unfinishedAnimations: document.getAnimations().filter(animation => animation.playState !== 'finished' && !approvedLoop(animation))
            .map(animation => ({ name: animation.animationName ?? null,
              property: animation.transitionProperty ?? null, state: animation.playState })),
        } };
      }, { loopRules: ambientLoopRules });
      await testInfo.attach(`${mode}-deep-main-settled-paint`, {
        body: JSON.stringify(settledPaint, null, 2), contentType: 'application/json',
      });
      expect(settledPaint.paint.unfinishedAnimations).toEqual([]);
      if (mode === 'fallback') references.set('deep-main-settled-paint', settledPaint.paint);
      else if (mode === 'optimized') {
        expect(settledPaint.paint, 'Both paths begin after identical actual post-scroll paint completion')
          .toEqual(references.get('deep-main-settled-paint'));
      }
      await installPaintProbe(page, mode);
      try {
        await expectCompleteOldPaint(page, motionMode, testInfo, 'deep-main-first', comparison);
        await expectWheelInterruption(page, main, motionMode, testInfo, 'deep-main-after-wheel', comparison);
        if (motionMode === 'full') await expectReversalPixels(page, testInfo, comparison);
      } finally {
        await page.evaluate(() => window.outgoingLayoutProbe.restore());
      }
      await waitForAnimations(page);
      await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
    }
  });
}

test('nested classics paint preserves inner reading lines independently of main scrolling', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  const references = new Map();
  for (const mode of captureModes(motionMode)) {
    const comparison = { mode, references };
    await page.goto('/yunqi/birth');
    await fillBirthDate(page, '1990-05-12');
    await page.getByRole('button', { name: '确认并对照', exact: true }).click();
    await page.getByRole('link', { name: '全部原文', exact: true }).click();
    const reader = page.getByRole('region', { name: '出生原文阅读区', exact: true });
    await expect(reader).toBeVisible();
    await waitForAnimations(page);
    if (await page.locator('.theme-root').getAttribute('data-theme') !== 'light') {
      await themeClick(page); await waitForAnimations(page);
    }
    const outer = await page.getByRole('main').evaluate(node => node.scrollTop);
    const inner = await reader.evaluate(node => {
      node.scrollTop = (node.scrollHeight - node.clientHeight) * 0.55;
      return node.scrollTop;
    });
    expect(inner).toBeGreaterThan(100);
    await twoFrames(page);
    // The footer changes both scrollports' heights before this pixel-exact comparison.
    await waitForAnimations(page);
    await installPaintProbe(page, mode);
    try {
      await expectCompleteOldPaint(page, motionMode, testInfo, 'nested-reader-first', comparison);
      await expectWheelInterruption(page, reader, motionMode, testInfo, 'nested-reader-after-wheel', comparison);
      expect(await page.getByRole('main').evaluate(node => node.scrollTop)).toBe(outer);
    } finally {
      await page.evaluate(() => window.outgoingLayoutProbe.restore());
    }
    await waitForAnimations(page);
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  }
});

test('a theme picture freezes a real disclosure at its partially expanded painted height', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  const references = new Map();
  for (const mode of captureModes(motionMode)) {
    const comparison = { mode, references };
    await loadCurrent(page);
    await waitForAnimations(page);
    if (await page.locator('.theme-root').getAttribute('data-theme') !== 'light') {
      await themeClick(page); await waitForAnimations(page);
    }
    await installPaintProbe(page, mode);
    const timeline = motionMode === 'full' ? await page.context().newCDPSession(page) : null;
    const started = [];
    const canceled = new Set();
    let originalRate = 1;
    let prepareCapture;
    try {
      if (timeline) {
        timeline.on('Animation.animationStarted', ({ animation }) => started.push(animation));
        timeline.on('Animation.animationCanceled', ({ id }) => canceled.add(id));
        await timeline.send('Animation.enable');
        originalRate = (await timeline.send('Animation.getPlaybackRate')).playbackRate;
        await timeline.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
      }
      await page.locator('.current-all-stages > summary').click();
      await expect(page.locator('.current-all-stages')).toHaveAttribute('open', '');
      if (timeline) {
        // Native ::details-content runs on an internal UA slot and is absent
        // from document.getAnimations(). Pause its actual document timeline.
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => {
          const css = getComputedStyle(document.querySelector('.current-all-stages'), '::details-content');
          return Number(css.opacity) > 0.2 && Number(css.opacity) < 0.6 && parseFloat(css.blockSize) > 0;
        }, undefined, { polling: 'raf' });
        await timeline.send('Animation.setPlaybackRate', { playbackRate: 0 });
        const nodes = new Map();
        const running = started.filter(animation => animation.playState === 'running');
        for (const backendNodeId of new Set(running.map(animation => animation.source.backendNodeId))) {
          const { node } = await timeline.send('DOM.describeNode', { backendNodeId, depth: 0 });
          nodes.set(backendNodeId, node);
        }
        const native = running.filter(animation => {
          const node = nodes.get(animation.source.backendNodeId);
          return node.nodeName === 'SLOT' && node.attributes?.includes('details-content');
        });
        expect(native.map(animation => animation.name).sort()).toEqual(['content-visibility', 'height', 'opacity']);
        const time = native[0].source.duration * 0.35;
        // Both captures use the same true CSS animation frame, including the
        // chevron/header effects started with that opening. No CSS is replaced.
        const simultaneous = running.filter(animation => animation.startTime === native[0].startTime);
        await testInfo.attach(`${mode}-opening-animation-ids`, {
          body: JSON.stringify(simultaneous.map(a => ({
            id: a.id, name: a.name, canceled: canceled.has(a.id),
            element: nodes.get(a.source.backendNodeId).attributes,
          }))), contentType: 'application/json',
        });
        // While the scroll range changes, a new water level replaces the
        // previous CSS transition. CDP rejects a seek on that canceled ID.
        // Only that decoration is settled separately below. The three native
        // slot transitions, chevron and header must still all be seekable.
        const seekable = simultaneous.filter(animation => {
          const node = nodes.get(animation.source.backendNodeId);
          return !(canceled.has(animation.id) && animation.name === 'transform' &&
            node.attributes?.includes('panel-back-to-top__liquid'));
        });
        await timeline.send('Animation.seekAnimations', { animations: seekable.map(animation => animation.id), currentTime: time });
        await twoFrames(page);
        const opening = await page.evaluate(() => {
          const details = document.querySelector('.current-all-stages');
          const style = getComputedStyle(details, '::details-content');
          const main = document.querySelector('main');
          const summary = details.querySelector('summary').getBoundingClientRect();
          main.scrollTop += summary.y - main.getBoundingClientRect().y - (parseFloat(getComputedStyle(main).scrollPaddingTop) || 0) - 32;
          return { height: parseFloat(style.blockSize), opacity: parseFloat(style.opacity), actualHeight: details.getBoundingClientRect().height };
        });
        await testInfo.attach(`${mode}-real-disclosure-opening`, {
          body: JSON.stringify({ opening, time, native, nodes: [...nodes.values()] }, null, 2), contentType: 'application/json',
        });
        expect(opening.height).toBeGreaterThan(0);
        expect(opening.opacity).toBeGreaterThan(0);
        expect(opening.opacity).toBeLessThan(1);
        prepareCapture = () => settlePartialDisclosureScrollPaint(page, testInfo, comparison, timeline, native, time, opening);
      } else await waitForAnimations(page);
      await twoFrames(page);
      await expectCompleteOldPaint(page, motionMode, testInfo, 'opening-disclosure', comparison, prepareCapture);
    } finally {
      if (timeline) {
        await timeline.send('Animation.setPlaybackRate', { playbackRate: originalRate });
        await timeline.detach();
      }
      await page.evaluate(() => window.outgoingLayoutProbe.restore());
    }
    await waitForAnimations(page);
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  }
});
