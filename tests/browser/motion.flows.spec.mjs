import { test, expect, loadCurrent, expectTypeScale, scanAccessibility, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate, expectBirthComparison } from './birth-helpers.mjs';
import { answerConstitution, expectConstitutionResults, constitutionResultValues, confirmConstitutionDestruction, openConstitutionAnswerEdit } from './constitution-helpers.mjs';
import { expectedMotionLevel, expectMotionCopy, expectMotionDurations, expectImmediateFocusRing, expectIndicatorAligned, observeViewTransitions, observeOffAction, themeClipGeometry } from './motion-helpers.mjs';

test('accessibility animation gate observes completion and times out on paused motion', async ({ page }) => {
  await page.setContent('<p>动画收敛辅助回归</p>');
  expect(await page.evaluate(() => document.body.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 180, fill: 'forwards' }).playState)).toBe('running');
  await waitForAnimations(page);
  expect(await page.evaluate(() => document.getAnimations().map(animation => animation.playState))).toEqual(['finished']);
  await expect(page.locator('body')).toHaveCSS('opacity', '1');

  await page.evaluate(() => document.body.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 180 }).pause());
  await expect(waitForAnimations(page, { timeout: 100 })).rejects.toThrow(/Timeout/);
});

test('focus-ring helper accepts idle defaults and rejects transition outline 120ms', async ({ page }) => {
  await page.setContent('<style>button { outline: 2px solid black; outline-offset: 2px; }</style><button>焦点环回归</button>');
  const target = page.getByRole('button', { name: '焦点环回归', exact: true });
  await expectImmediateFocusRing(page, target);
  await target.evaluate(element => { element.style.transition = 'outline 120ms'; });
  await expect(expectImmediateFocusRing(page, target)).rejects.toThrow(/Focus outline transitions must have zero duration/);
});

test('the footer disappears completely while the panel or a classics reader scrolls', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const footer = page.locator('.panel-shell__footer');
  const back = page.getByRole('button', { name: '返回顶部', exact: true });
  const offset = node => node.scrollTop;
  const scrollAndReturn = async scroller => {
    await expect(footer).toBeInViewport({ ratio: 1 });
    await scroller.focus();
    await scroller.evaluate(node => { node.scrollTop = node.scrollHeight; });
    await expect.poll(() => scroller.evaluate(offset)).toBeGreaterThan(240);
    await expect(footer).toHaveAttribute('inert', '');
    if (expectedMotionLevel(motionMode) === 'reduced') await expect(footer).toHaveCSS('opacity', '0');
    else await expect(footer).not.toBeInViewport();
    await expect(back).toBeInViewport({ ratio: 1 });
    await expect(footer.getByRole('button', { includeHidden: true })).toHaveCount(0);

    await back.press('Enter');
    await expect.poll(() => scroller.evaluate(offset)).toBe(0);
    await expect(scroller).toBeFocused();
    await expect(back).toHaveCount(0);
    await expect(footer).not.toHaveAttribute('inert');
    await expect(footer).toHaveCSS('opacity', '1');
    await expect(footer).toBeInViewport({ ratio: 1 });
  };
  await scrollAndReturn(main);

  await page.getByRole('link', { name: '原文与释义' }).click();
  await page.getByRole('button', { name: '全年', exact: true }).click();
  const reader = page.getByRole('region', { name: '全年原文', exact: true });
  await scrollAndReturn(reader);
  expect(await main.evaluate(offset)).toBe(0);
});

test('ink-water back to top follows scroll, fills on hover and lets wheel and touch interrupt', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const anchor = page.locator('.panel-back-to-top');
  const back = page.getByRole('button', { name: '返回顶部', exact: true });
  const liquid = anchor.locator('.panel-back-to-top__liquid');
  const wave = anchor.locator('.panel-back-to-top__wave');
  const top = () => main.evaluate(element => element.scrollTop);
  const bottom = () => main.evaluate(element => { element.scrollTop = element.scrollHeight; });
  const settleWater = async () => {
    await expect.poll(async () => {
      const expected = await main.evaluate(element => 86 - 78 * element.scrollTop / (element.scrollHeight - element.clientHeight));
      const actual = await anchor.evaluate(element => parseFloat(getComputedStyle(element).getPropertyValue('--water-offset')));
      return Math.abs(actual - expected);
    }).toBeLessThan(0.06);
  };
  await main.evaluate(element => { element.scrollTop = 240; });
  await expect.poll(top).toBe(240);
  await expect(back).toHaveCount(0);
  await main.evaluate(element => { element.scrollTop = 241; });
  await expect(back).toBeVisible();
  await settleWater();
  await bottom();
  await expect(anchor).toHaveAttribute('data-high-water', '');
  await expect(anchor).toHaveCSS('--water-offset', /^8(?:\.0+)?%$/);
  await waitForAnimations(page);
  const dock = await back.boundingBox();
  expect(dock).toMatchObject({ width: 48, height: 48 });
  expect((await main.boundingBox()).y + (await main.boundingBox()).height - dock.y - dock.height).toBeCloseTo(22, 0);

  if (expectedMotionLevel(motionMode) !== 'full') {
    await expect(wave).toHaveCSS('animation-name', 'none');
    await back.press('Enter');
    await expect(anchor).not.toHaveAttribute('data-returning');
    expect(await top()).toBe(0);
    return;
  }

  await expect(wave).toHaveCSS('animation-name', 'back-to-top-wave');
  await expect(wave).toHaveCSS('animation-duration', '3.4s');
  await back.hover();
  await expect.poll(() => liquid.evaluate(element => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return matrix.f / element.offsetHeight;
  })).toBeCloseTo(-0.06, 2);
  await page.mouse.move(170, 360);
  await expectMotionDurations(page, testInfo, 'back-to-top-motion');

  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 200));
  try {
    const start = await top();
    await back.press('Enter');
    await expect(anchor).toHaveAttribute('data-returning', '');
    await page.clock.runFor(96);
    const inFlight = await top();
    // The last paint may be one frame behind the controlled wall time.
    expect(inFlight).toBeGreaterThanOrEqual(Math.floor(start * (1 - 96 / 780) ** 5));
    expect(inFlight).toBeLessThanOrEqual(Math.ceil(start * (1 - 80 / 780) ** 5));
    await page.mouse.wheel(0, 20);
    await expect(anchor).not.toHaveAttribute('data-returning');
    await page.clock.runFor(800);
    expect(await top()).toBeGreaterThan(0);

    await bottom();
    await page.clock.runFor(32);
    await back.press('Enter');
    await page.clock.runFor(96);
    await main.dispatchEvent('touchstart');
    await expect(anchor).not.toHaveAttribute('data-returning');
    const interrupted = await top();
    await page.clock.runFor(800);
    expect(await top()).toBe(interrupted);
    await testInfo.attach('back-to-top-positions', { body: JSON.stringify({ start, inFlight, interrupted }), contentType: 'application/json' });
  } finally {
    await page.clock.resume();
  }
});

test('motion matrix preserves current, drilldown, birth, scoring, edit, destruction and notch focus', async ({ page, motionMode, diagnostics }, testInfo) => {
  const current = await loadCurrent(page);
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', expectedMotionLevel(motionMode));
  if (motionMode === 'missing-transition') expect(await page.evaluate(() => 'startViewTransition' in document)).toBe(false);
  await expectMotionDurations(page, testInfo, 'current-durations');
  await expectImmediateFocusRing(page, page.getByRole('link', { name: '年度详情', exact: true }));
  await page.locator('.current-overview__quote a').press('Enter');
  await expect(page.locator('.current-classics')).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
  await page.getByRole('button', { name: '返回', exact: true }).press('Enter');
  await expect(page.locator('.current-annual-grid')).toContainText(`${current.facts.suiYun.element}运${current.facts.suiYun.state}`);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '年龄', exact: true })).toBeFocused();
  await fillBirthDate(page, '1990-05-12');
  const birthResponse = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  const birth = await (await birthResponse).json();
  await expectBirthComparison(page, birth.data);
  await page.getByRole('button', { name: '修改', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  const start = page.getByRole('button', { name: '开始体质测评', exact: true });
  await start.click();
  const session = page.getByRole('region', { name: '本次对照体质测评', exact: true });
  const scored = await answerConstitution(page, session, { values: constitutionResultValues });
  const actions = page.locator('.panel-shell__actions');
  const score = await scored.response();
  expect(score.status()).toBe(200);
  const { data: assessment } = await score.json();
  await expectConstitutionResults(page, assessment, session);
  await expect(session.locator('.constitution-decision h4')).toBeFocused();
  await expectMotionDurations(page, testInfo, 'result-durations');
  await expectTypeScale(page, testInfo, 'motion-result');
  const scan = await scanAccessibility(page);
  expect(scan.violations).toEqual([]);
  await openConstitutionAnswerEdit(page, 26, true);
  await expect(session.locator('.constitution-question-title')).toBeFocused();
  await page.keyboard.press(String(constitutionResultValues[25] % 5 + 1));
  await actions.getByRole('button', { name: '保存并重新计分', exact: true }).press('Enter');
  await expect(session.locator('.constitution-decision h4')).toBeFocused();
  await actions.getByRole('button', { name: '结束并销毁', exact: true }).press('Enter');
  await confirmConstitutionDestruction(page, true);
  await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
  await expect(session.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
  const compact = page.getByRole('button', { name: /^速览运气通/ });
  await expect(compact).toBeFocused();
  await compact.press('Enter');
  await expectMotionDurations(page, testInfo, 'notch-durations');
  await page.getByRole('button', { name: /^展开运气通/ }).press('Enter');
  await expect(page.getByRole('button', { name: '收起为贴顶刘海' })).toBeFocused();
  await testInfo.attach('motion-functional-oracle', { body: JSON.stringify({
    mode: motionMode, current: current.facts.input.localTime,
    birth: birth.data, assessment,
    posts: diagnostics.requests.filter(request => request.method === 'POST').map(request => ({ path: new URL(request.url).pathname, body: request.body })),
  }), contentType: 'application/json' });
});

test('motion controls express automatic reset, persist manual choice and apply live system changes', async ({ page, motionMode, browser }, testInfo) => {
  await loadCurrent(page);
  const engine = `Chromium ${browser.version().split('.')[0]}`;
  const automaticReason = { full: 'default', reduced: 'system', off: 'url', 'missing-transition': 'no-view-transition' }[motionMode];
  await expectMotionCopy(page, { level: expectedMotionLevel(motionMode), reason: automaticReason, engine });
  const controls = page.getByRole('radiogroup', { name: '动效', exact: true });
  await expect(controls.getByRole('radio', { name: '自动', exact: true })).toBeChecked();
  for (const [label, level] of [['精简', 'reduced'], ['关闭', 'off'], ['标准', 'full']]) {
    const button = controls.getByRole('radio', { name: label, exact: true });
    await expectImmediateFocusRing(page, button);
    await button.press('Space');
    await expect(button).toBeChecked();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode === 'off' ? 'off' : level);
    await expectMotionCopy(page, { level: motionMode === 'off' ? 'off' : level, reason: motionMode === 'off' ? 'url' : 'manual', engine });
    await expectMotionDurations(page, testInfo, `manual-${level}`);
    expect(await page.evaluate(() => localStorage.getItem('yunqi-motion'))).toBe(level);
  }
  await page.reload();
  await expect(page.locator('.current-overview')).toBeVisible();
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode === 'off' ? 'off' : 'full');
  await expectMotionCopy(page, { level: motionMode === 'off' ? 'off' : 'full', reason: motionMode === 'off' ? 'url' : 'manual', engine });
  await controls.getByRole('radio', { name: '自动', exact: true }).press('Space');
  expect(await page.evaluate(() => localStorage.getItem('yunqi-motion'))).toBe('auto');
  await expectMotionCopy(page, { level: expectedMotionLevel(motionMode), reason: automaticReason, engine });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode === 'off' ? 'off' : 'reduced');
  await expectMotionCopy(page, { level: motionMode === 'off' ? 'off' : 'reduced', reason: motionMode === 'off' ? 'url' : 'system', engine });
  await expectMotionDurations(page, testInfo, 'system-reduced');
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'off');
  await expectMotionCopy(page, { level: 'off', reason: motionMode === 'off' ? 'url' : 'forced-colors', engine });
  await expectMotionDurations(page, testInfo, 'forced-colors-off');
  await controls.getByRole('radio', { name: '标准', exact: true }).press('Space');
  await expectMotionCopy(page, { level: 'off', reason: motionMode === 'off' ? 'url' : 'forced-colors', engine });
  await controls.getByRole('radio', { name: '自动', exact: true }).press('Space');
  await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' });
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode === 'off' ? 'off' : motionMode === 'missing-transition' ? 'reduced' : 'full');
  await expectMotionCopy(page, { level: motionMode === 'off' ? 'off' : motionMode === 'missing-transition' ? 'reduced' : 'full',
    reason: motionMode === 'off' ? 'url' : motionMode === 'missing-transition' ? 'no-view-transition' : 'default', engine });
});

test.describe('first-run motion preference', () => {
  test.use({ motionPreference: null, cachedIdleFrames: 'reduced' });

  test('starts in Standard and remembers an explicit Automatic selection after reload', async ({ page, motionMode }) => {
    await loadCurrent(page);
    const settings = page.locator('.motion-settings');
    const root = page.locator('.theme-root');
    await settings.locator('summary').click();
    expect(await page.evaluate(() => localStorage.getItem('yunqi-motion'))).toBeNull();
    await expect(settings.getByRole('radio', { name: '标准', exact: true })).toBeChecked();
    const initialLevel = motionMode === 'off' ? 'off' : 'full';
    await expect(root).toHaveAttribute('data-motion', initialLevel);
    const chevron = settings.locator('.current-more__chevron');
    await expect(chevron).toHaveCSS('transition-duration', initialLevel === 'full' ? '0.18s' : '0s');
    const main = page.getByRole('main');
    // A real keyboard action takes over from the disclosure reveal before
    // measuring the next wheel notch from the top of the panel.
    await main.focus();
    await page.keyboard.press('Control+Home');
    await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(0);
    await main.hover();
    await main.evaluate(node => {
      window.firstRunWheel = new Promise(resolve => document.addEventListener('wheel', event => {
        resolve(event.defaultPrevented && node.classList.contains('lenis-smooth'));
      }, { once: true, passive: true }));
    });
    await page.mouse.wheel(0, 120);
    expect(await page.evaluate(() => window.firstRunWheel)).toBe(initialLevel === 'full');
    await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(initialLevel === 'full' ? 108 : 120);

    const automatic = settings.getByRole('radio', { name: '自动', exact: true });
    await automatic.click();
    expect(await page.evaluate(() => localStorage.getItem('yunqi-motion'))).toBe('auto');
    await page.reload();
    await settings.locator('summary').click();
    await expect(automatic).toBeChecked();
    await expect(root).toHaveAttribute('data-motion', motionMode === 'off' ? 'off' : 'reduced');
  });
});

test.describe('automatic motion during transition playback', () => {
  test.use({ inFlightProbe: true });

  test('records a first theme or history transition only after actual playback', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Only standard automatic mode samples transitions.');
    await page.addInitScript(() => {
      if (location.pathname === '/yunqi/calculate') {
        history.replaceState({ idx: 0 }, '', '/yunqi/current');
        history.pushState({ idx: 1 }, '', '/yunqi/calculate');
      }
    });
    for (const first of ['theme', 'history']) {
      await page.goto(first === 'theme' ? '/yunqi/birth' : '/yunqi/calculate');
      await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
      await page.evaluate(() => {
        window.motionWrites = [];
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'yunqi-motion-frame-in-flight') {
            window.motionWrites.push({ value, playing: document.documentElement.dataset.motionPhase === 'playing' });
          }
          return set.call(this, key, value);
        };
      });
      if (first === 'theme') await page.locator('[data-theme-toggle]').click();
      else await page.goBack();
      await expect.poll(() => page.evaluate(() => window.motionWrites)).toEqual([
        { value: expect.stringMatching(/^(full|frame-in-flight)$/), playing: false },
      ]);
    }
  });

  test('defers the tab and edition sample until the later slide has finished', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Only standard automatic mode samples transitions.');
    await page.goto('/yunqi/birth');
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    await page.evaluate(() => {
      window.motionOrder = [];
      const seen = new WeakSet();
      new MutationObserver(() => {
        if (document.documentElement.dataset.motionPhase !== 'playing') return;
        const layer = document.querySelector('[data-motion-outgoing="slide-fade"]');
        if (!layer || seen.has(layer)) return;
        const outgoing = document.getAnimations().find(a => a.animationName === 'workbench-slide-out');
        if (!outgoing) return;
        seen.add(layer);
        // Guarantee that the second slide outlives the tab spring on every runner.
        outgoing.updatePlaybackRate(0.2);
        window.motionOrder.push('edition ready');
        void outgoing.finished.then(() => window.motionOrder.push('edition finished'));
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'], childList: true, subtree: true });
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'yunqi-motion-frame-in-flight') window.motionOrder.push('sample saved');
        return set.call(this, key, value);
      };
    });
    await page.getByRole('link', { name: '体质量表', exact: true }).press('Enter');
    await page.getByRole('radio', { name: '男性量表', exact: true }).press('Enter');
    await expect.poll(() => page.evaluate(() => window.motionOrder)).toEqual([
      'edition ready', 'edition finished', 'sample saved',
    ]);
  });
});

test.describe('M1-e environment-related CPU sampling', () => {
  test.use({ inFlightProbe: true });
  test('20x CPU tab transitions report the in-flight downgrade (environment-related)', async ({ page, context, motionMode, browser }, testInfo) => {
    test.skip(motionMode !== 'full', 'The CDP observation runs once, in flows-chromium only.');
    test.setTimeout(90_000);
    testInfo.annotations.push({ type: 'environment-related', description: '20x throttling depends on host rendering load; expected downgrade is a soft assertion.' });
    const cdp = await context.newCDPSession(page);
    const observations = [];
    try {
      // Load at normal speed: the card measures the two tab switches, and a
      // throttled initial load can exceed the API wait on a shared CI runner.
      await loadCurrent(page);
      await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
      expect(await page.evaluate(() => sessionStorage.getItem('yunqi-motion-frame-in-flight'))).toBeNull();
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
      await page.evaluate(() => {
        window.cpuMotionSample = { intervals: [], loaf: [] };
        let previous;
        const sample = timestamp => {
          if (previous !== undefined) window.cpuMotionSample.intervals.push(timestamp - previous);
          previous = timestamp;
          window.cpuMotionFrame = requestAnimationFrame(sample);
        };
        window.cpuMotionFrame = requestAnimationFrame(sample);
        if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
          window.cpuMotionObserver = new PerformanceObserver(list => {
            window.cpuMotionSample.loaf.push(...list.getEntries().map(entry => ({ startTime: entry.startTime, duration: entry.duration })));
          });
          window.cpuMotionObserver.observe({ type: 'long-animation-frame', buffered: false });
        }
      });
      for (const label of ['先天对照', '当下运气']) {
        // The SPA commits this transition in a view-transition callback.
        // Await the route and its focus target explicitly after dispatch.
        await page.getByRole('link', { name: label, exact: true }).click({ noWaitAfter: true });
        await expect(page).toHaveURL(label === '先天对照' ? /\/yunqi\/birth(?:\?|$)/ : /\/yunqi\/current(?:\?|$)/);
        if (label === '先天对照') {
          await expect(page.getByRole('textbox', { name: '年龄' })).toBeFocused();
        } else await expect(page.getByRole('main')).toBeFocused();
        await waitForAnimations(page);
        observations.push(await page.evaluate(label => ({ label, level: document.querySelector('.theme-root').dataset.motion,
          stored: sessionStorage.getItem('yunqi-motion-frame-in-flight') }), label));
      }
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem('yunqi-motion-frame-in-flight'))).not.toBeNull();
      const actual = await page.evaluate(() => ({ level: document.querySelector('.theme-root').dataset.motion,
        stored: sessionStorage.getItem('yunqi-motion-frame-in-flight'), sample: window.cpuMotionSample }));
      const reason = actual.stored === 'frame-in-flight' ? 'frame-in-flight' : 'default';
      await expectMotionCopy(page, { level: actual.level, reason, engine: `Chromium ${browser.version().split('.')[0]}` });
      await testInfo.attach('20x-cpu-motion-observation', { body: JSON.stringify({ rate: 20, environmentRelated: true, observations, ...actual }), contentType: 'application/json' });
      expect.soft(actual.level, 'Environment-related: 20x CPU should downgrade after two tab switches').toBe('reduced');
      expect.soft(actual.stored, 'Environment-related: the downgrade should be attributed to in-flight sampling').toBe('frame-in-flight');
    } finally {
      // Restore this owned page even when an assertion fails.
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await page.evaluate(() => { cancelAnimationFrame(window.cpuMotionFrame); window.cpuMotionObserver?.disconnect(); });
      await testInfo.attach('20x-cpu-tab-observations', { body: JSON.stringify(observations), contentType: 'application/json' });
      await cdp.detach();
    }
  });
});

test('tab feedback settles on the latest selection when reversed mid-flight', async ({ page, motionMode }, testInfo) => {
  await page.goto('/src/test/design-foundations.html');
  const nav = page.getByRole('navigation', { name: '视图', exact: true });
  await expectIndicatorAligned(page, nav);
  const last = nav.getByRole('link', { name: '体质量表' });
  const indicator = nav.locator('.motion-segment-indicator');
  if (motionMode !== 'full') {
    await last.press('Enter');
    await expect(last).toHaveAttribute('aria-current', 'page');
    await expect(nav).toHaveAttribute('data-indicator-animated', 'false');
    await expectIndicatorAligned(page, nav);
    return;
  }
  // Sample the rendered edges in the same frame. Reverse before reaching the
  // far target, then verify the thumb retains momentum and the latest selection.
  const trace = await nav.evaluateHandle(track => {
    const pill = track.querySelector('.motion-segment-indicator');
    const links = [...track.querySelectorAll('a')];
    const home = links[0].getBoundingClientRect();
    const frames = [];
    let reversed = false;
    function sample() {
      const rect = pill.getBoundingClientRect();
      frames.push({ x: rect.left - home.left, width: rect.width, height: rect.height,
        selected: track.querySelector('[aria-current="page"]').textContent });
      if (!reversed && frames.at(-1).x > 24) {
        reversed = true;
        links[0].click();
      }
      if (frames.length < 240 && (!reversed || track.dataset.indicatorAnimated === 'true')) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    return { frames, width: home.width, height: home.height };
  });
  try {
    await last.press('Enter');
    await expect(nav.getByRole('link', { name: '当下运气' })).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => trace.evaluate(t => t.frames.some(f => f.selected === '体质量表'))).toBe(true);
    await expect(nav).toHaveAttribute('data-indicator-animated', 'false');
    await expectIndicatorAligned(page, nav);
    const { frames, width, height } = await trace.jsonValue();
    await testInfo.attach('tab-rebound-frames', { body: JSON.stringify(frames), contentType: 'application/json' });
    expect(frames.some(f => f.width > width * 1.05 && f.height < height * .99)).toBe(true);
    const returned = frames.filter(f => f.selected === '当下运气' && f.x > 5);
    expect(returned.length).toBeGreaterThan(1);
    expect(Math.max(...returned.map(f => f.x))).toBeGreaterThan(returned[0].x);
    await last.hover();
    await page.mouse.down();
    try {
      await expect.poll(async () => (await indicator.boundingBox()).height / height).toBeLessThan(.975);
    } finally { await page.mouse.up(); }
    await expect(nav).toHaveAttribute('data-indicator-animated', 'false');
    await expectIndicatorAligned(page, nav);
    const bounds = await nav.evaluate(async track => {
      const links = [...track.querySelectorAll('a')];
      const pill = track.querySelector('.motion-segment-indicator');
      const rail = track.getBoundingClientRect();
      const samples = [];
      async function move(index, interrupt) {
        const target = links[index];
        target.click();
        for (let i = 0; i < 200; i++) {
          await new Promise(requestAnimationFrame);
          const rect = pill.getBoundingClientRect();
          samples.push({ left: rect.left - rail.left, right: rail.right - rect.right });
          if (target.getAttribute('aria-current') !== 'page') continue;
          if (interrupt ? rect.left < rail.x + rail.width / 2 : track.dataset.indicatorAnimated === 'false') return;
        }
        throw new Error('Segment travel did not reach its expected position');
      }
      await move(0, false);
      await move(2, false);
      await move(0, true);
      await move(2, false);
      return { minLeft: Math.min(...samples.map(v => v.left)), minRight: Math.min(...samples.map(v => v.right)), frames: samples.length };
    });
    await testInfo.attach('tab-track-bounds', { body: JSON.stringify(bounds), contentType: 'application/json' });
    expect(bounds.minLeft).toBeGreaterThanOrEqual(0);
    expect(bounds.minRight).toBeGreaterThanOrEqual(0);
    await expectIndicatorAligned(page, nav);
  } finally { await trace.dispose(); }
});

test('segmented indicators align after selection and narrow resize across tabs, reading scopes and sex', async ({ page, motionMode }, testInfo) => {
  async function checkResize(track) {
    await expectIndicatorAligned(page, track);
    await page.setViewportSize({ width: 360, height: 640 });
    await expect(track).toHaveAttribute('data-indicator-animated', 'false');
    await expectIndicatorAligned(page, track);
    await page.setViewportSize({ width: 400, height: 860 });
    await expectIndicatorAligned(page, track);
  }
  await loadCurrent(page);
  await waitForAnimations(page);
  await observeViewTransitions(page);
  const tabs = page.getByRole('navigation', { name: '工作台导航', exact: true });
  await checkResize(tabs);
  for (const label of ['先天对照', '体质量表', '先天对照', '当下运气']) {
    await tabs.getByRole('link', { name: label, exact: true }).click();
    if (label === '先天对照') {
      await expect(page.getByRole('textbox', { name: '年龄' })).toBeFocused();
    } else await expect(page.getByRole('main')).toBeFocused();
    await expect.poll(() => page.getByRole('main').evaluate(element => element.scrollTop)).toBe(0);
    await expect(tabs.locator('.motion-segment-indicator')).toBeVisible();
    await checkResize(tabs);
    await expect(tabs).toHaveAttribute('data-indicator-animated', 'false');
    // Inspect retained-session rectangles after navigation and resize settle.
    await waitForAnimations(page);
    const hiddenSessions = page.locator('.retained-session[hidden]');
    for (const hidden of await hiddenSessions.all()) {
      await expect(hidden).toHaveAttribute('inert', '');
      await expect(hidden).toHaveCSS('display', 'none');
      expect(await hidden.ariaSnapshot()).toBe('');
      expect(await hidden.evaluate(session => [...session.querySelectorAll('*')].every(element => element.getClientRects().length === 0))).toBe(true);
    }
    // Walk real keyboard focus while previously visited sessions stay mounted.
    // Then restore the navigation's main focus without moving its scroll.
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.retained-session[hidden]')))).toBe(false);
    }
    await page.getByRole('main').focus();
  }
  const transitions = await page.evaluate(() => window.motionTransitions);
  if (motionMode === 'full') {
    expect(transitions.map(sample => sample.direction)).toEqual(['forward', 'forward', 'backward', 'backward']);
    for (const sample of transitions) {
      expect(sample.outgoing).toEqual({ scope: 'navigation', inert: true, ariaHidden: 'true', pointerEvents: 'none', pictures: 1 });
      expect(sample.after).not.toBe(sample.before);
      for (const session of [...sample.beforeSessions, ...sample.afterSessions].filter(session => session.hidden)) {
        expect(session).toMatchObject({ inert: true });
      }
    }
  } else expect(transitions).toEqual([]);
  await testInfo.attach('tab-transition-snapshots', { body: JSON.stringify(transitions), contentType: 'application/json' });

  await page.getByRole('link', { name: '原文与释义', exact: true }).click();
  const currentScopes = page.getByRole('group', { name: '原文范围', exact: true });
  await checkResize(currentScopes);
  await currentScopes.getByRole('button', { name: '全年', exact: true }).press('Enter');
  await checkResize(currentScopes);
  await currentScopes.getByRole('button', { name: '当下阶段', exact: true }).click();
  await expectIndicatorAligned(page, currentScopes);
  await expectMotionDurations(page, testInfo, 'reading-indicator-durations');
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  await page.getByRole('link', { name: '全部原文', exact: true }).click();
  const birthScopes = page.getByRole('navigation', { name: '出生原文范围', exact: true });
  await checkResize(birthScopes);
  await birthScopes.getByRole('button', { name: '全年', exact: true }).click();
  await checkResize(birthScopes);
  await birthScopes.getByRole('button', { name: '出生阶段', exact: true }).press('Enter');
  await expectIndicatorAligned(page, birthScopes);
  const scan = await scanAccessibility(page);
  expect(scan.violations).toEqual([]);

  // The real questionnaire immediately folds its sex selector after choosing.
  // Its shared component fixture keeps the choice mounted for geometry checks.
  await page.goto('/src/test/design-foundations.html');
  const sex = page.getByRole('radiogroup', { name: '量表所用性别', exact: true });
  await sex.getByRole('radio', { name: '男', exact: true }).click();
  await checkResize(sex);
  await sex.getByRole('radio', { name: '男', exact: true }).press('ArrowRight');
  await expect(sex.getByRole('radio', { name: '女', exact: true })).toBeChecked();
  await checkResize(sex);
});

test('drilldown returns restore scroll within 2px and the original entry for mouse and keyboard in every mode', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  await observeViewTransitions(page);
  const main = page.getByRole('main');
  const observations = [];
  for (const input of ['mouse', 'keyboard']) {
    for (const [label, content] of [
      ['原文与释义', '.current-classics'], ['年度详情', '.drilldown-annual-summary'], ['指定时点', '.drilldown-time-form'],
    ]) {
      const entry = page.getByRole('link', { name: label, exact: true });
      await entry.scrollIntoViewIfNeeded();
      await entry.focus();
      await waitForAnimations(page);
      const before = await main.evaluate(element => element.scrollTop);
      const entryHref = await entry.getAttribute('href');
      expect(before).toBeGreaterThan(0);
      if (input === 'mouse') await entry.click();
      else await page.keyboard.press('Enter');
      await expect(page).toHaveURL(label === '原文与释义' ? /\/yunqi\/current\/classics(?:\?motion=off)?$/ : label === '年度详情' ? /\/yunqi\/year\/\d{4}(?:\?motion=off)?$/ : /\/yunqi\/calculate(?:\?motion=off)?$/);
      const title = label === '指定时点'
        ? main.getByRole('heading', { name: '指定时点分析', exact: true })
        : page.getByRole('region', { name: '页面导航', exact: true }).getByRole('heading', { name: label, exact: true });
      await expect(title).toBeVisible();
      await expect(page.locator(content)).toBeVisible();
      await expect(main).toBeFocused();
      await expectMotionDurations(page, testInfo, `${input}-${label}-durations`);
      const back = page.getByRole('button', { name: '返回', exact: true });
      const entrySelector = label === '原文与释义' ? '.current-overview__quote a' : `.current-more a[href="${entryHref}"]`;
      if (motionMode === 'off') await observeOffAction(page, '.panel-shell__drilldown button', entrySelector);
      if (input === 'mouse') await back.click();
      else { await back.focus(); await page.keyboard.press('Enter'); }
      if (motionMode === 'off') expect(await page.evaluate(() => window.motionActionTime)).toBeLessThanOrEqual(290);
      await expect(page).toHaveURL(/\/yunqi\/current(?:\?motion=off)?$/);
      await expect(entry).toBeFocused();
      await waitForAnimations(page);
      await expect.poll(async () => Math.abs(await main.evaluate(element => element.scrollTop) - before)).toBeLessThanOrEqual(2);
      observations.push({ input, label, before, after: await main.evaluate(element => element.scrollTop) });
    }
  }
  const transitions = await page.evaluate(() => window.motionTransitions);
  if (motionMode === 'full') {
    expect(transitions.map(sample => sample.direction)).toEqual(Array.from({ length: 6 }, () => ['forward', 'backward']).flat());
    for (const sample of transitions.filter(sample => sample.direction === 'forward')) {
      expect(sample.outgoing).toEqual({ scope: sample.scope, inert: true, ariaHidden: 'true', pointerEvents: 'none', pictures: 1 });
    }
  } else expect(transitions).toEqual([]);
  await testInfo.attach('drilldown-restoration', { body: JSON.stringify({ mode: motionMode, observations, transitions }), contentType: 'application/json' });
  const scan = await scanAccessibility(page);
  expect(scan.violations).toEqual([]);
});

test('theme colors commit together, suppress element transitions and reveal the dark palette around the toggle', async ({ page, motionMode }, testInfo) => {
  await loadCurrent(page);
  await waitForAnimations(page);
  await observeViewTransitions(page);
  const direct = [];
  const toggle = page.locator('[data-theme-toggle]');
  const midpoints = new Map();
  if (motionMode === 'full') await page.evaluate(() => {
    window.observeThemeReveal = () => new Promise(resolve => {
      const observer = new MutationObserver(() => {
        const html = document.documentElement;
        if (html.dataset.motionPhase !== 'playing' || html.dataset.viewTransition !== 'theme') return;
        const direction = html.dataset.themeReveal;
        const effect = document.getAnimations().find(animation => animation.animationName === 'theme-circle-reveal');
        if (!effect) return;
        observer.disconnect();
        const picture = effect.effect.target;
        // Freeze a real intermediate frame so the evidence shows both palettes.
        effect.pause();
        const drawn = [0, 240, 360, 600].map(time => {
          effect.currentTime = time;
          return getComputedStyle(picture).clipPath;
        });
        effect.currentTime = 240;
        window.themeRevealAnimation = effect;
        resolve({ direction, active: picture.hasAttribute('data-motion-picture'), drawn,
          duration: effect.effect.getTiming().duration, easing: getComputedStyle(picture).animationTimingFunction,
          playback: getComputedStyle(picture).animationDirection, blend: getComputedStyle(picture).mixBlendMode });
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'], childList: true, subtree: true });
    });
  });
  for (const theme of ['dark', 'light']) {
    // Read the direct fallback in the click's own task, before its two-frame
    // marker cleanup. Full mode records the same facts in the real callback.
    if (motionMode === 'full') {
      await page.evaluate(() => { window.themeSample = window.observeThemeReveal(); });
      await toggle.press(theme === 'dark' ? 'Enter' : 'Space');
      await expect(toggle).toBeFocused();
    } else direct.push(await page.evaluate(() => {
      document.querySelector('[data-theme-toggle]').click();
      const root = document.querySelector('.theme-root');
      return { theme: root.dataset.theme, switching: root.hasAttribute('data-theme-switching'),
        suppressed: [...root.querySelectorAll('*')].every(element => getComputedStyle(element).transitionDuration.split(',').every(duration => Number.parseFloat(duration) === 0)) };
    }));
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    await expect(toggle).toHaveAttribute('aria-pressed', String(theme === 'dark'));
    if (motionMode === 'full') {
      const sample = await page.evaluate(() => window.themeSample);
      const bounds = await toggle.boundingBox();
      const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
      const { width, height } = page.viewportSize();
      const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
      if (theme === 'dark') {
        // A zero-radius keyframe must keep the same segment types for compositor interpolation.
        for (const clip of sample.drawn) expect(clip.match(/ C /g)).toHaveLength(4);
      }
      const clips = [sample.drawn[0], sample.drawn.at(-1)].map(themeClipGeometry);
      const expected = theme === 'dark' ? [0, radius] : [radius, 0];
      for (const [index, { radius: size, x: cx, y: cy }] of clips.entries()) {
        expect(size).toBeCloseTo(expected[index], 2);
        expect(cx).toBeCloseTo(x, 2); expect(cy).toBeCloseTo(y, 2);
      }
      midpoints.set(theme, sample.drawn.slice(1, 3).map(clip => themeClipGeometry(clip).radius));
      expect(sample).toMatchObject({ direction: theme, active: true,
        duration: 600, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', playback: theme === 'dark' ? 'reverse' : 'normal', blend: 'normal' });
      const path = testInfo.outputPath(`theme-circle-${theme}-240ms.png`);
      await page.screenshot({ path });
      await testInfo.attach(`theme-circle-${theme}-240ms`, { path, contentType: 'image/png' });
      await page.evaluate(() => window.themeRevealAnimation.play());
    }
    await expectMotionDurations(page, testInfo, `theme-${theme}`);
    await waitForAnimations(page);
    await expect(page.locator('.theme-root')).not.toHaveAttribute('data-theme-switching');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-reveal');
  }
  const transitions = await page.evaluate(() => window.motionTransitions);
  if (motionMode === 'full') {
    const growing = midpoints.get('dark');
    const shrinking = midpoints.get('light');
    expect(growing[0]).toBeLessThan(growing[1]);
    expect(growing[0]).toBeCloseTo(shrinking[1], 2);
    expect(growing[1]).toBeCloseTo(shrinking[0], 2);
    expect(transitions.map(sample => sample.theme)).toEqual(['dark', 'light']);
    for (const sample of transitions) {
      expect(sample.scope).toBe('theme');
      expect(sample.outgoing).toEqual({ scope: 'theme', inert: true, ariaHidden: 'true', pointerEvents: 'none', pictures: 1 });
      expect(sample.switching).toBe(true);
      expect(sample.transitionsSuppressed).toBe(true);
    }
  } else {
    expect(transitions).toEqual([]);
    expect(direct).toEqual(['dark', 'light'].map(theme => ({ theme, switching: true, suppressed: true })));
  }
  await testInfo.attach('theme-transition-snapshots', { body: JSON.stringify({ direct, transitions }), contentType: 'application/json' });
  const scan = await scanAccessibility(page);
  expect(scan.violations).toEqual([]);
});

test.describe('standard motion with a system reduced-motion preference', () => {
  test.use({ motionPreference: 'full' });
  test('theme toggle changes immediately with Enter and Space', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Tests the explicit standard preset on a browser with native transitions.');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loadCurrent(page);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    await observeViewTransitions(page);
    const toggle = page.locator('[data-theme-toggle]');
    for (const [key, pressed] of [['Enter', 'true'], ['Space', 'false']]) {
      await toggle.press(key);
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-pressed', pressed);
      await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', pressed === 'true' ? 'dark' : 'light');
    }
    expect(await page.evaluate(() => window.motionTransitions)).toEqual([]);
  });
});

test('workbench segments keep their surface while pressed', async ({ page }) => {
  await page.goto('/yunqi/birth');
  const navigation = page.getByRole('navigation', { name: '工作台导航' });
  const precision = page.getByRole('radiogroup', { name: '出生年份录入方式' });
  async function checkPress(target) {
    await target.hover();
    await waitForAnimations(page);
    const resting = await target.evaluate(node => getComputedStyle(node).backgroundColor);
    if (!await target.evaluate(node => node.matches('[aria-current="page"], [aria-checked="true"], [aria-pressed="true"]'))) {
      expect(resting).toBe('rgba(0, 0, 0, 0)');
    }
    await page.mouse.down();
    try {
      await waitForAnimations(page);
      await expect(target).toHaveCSS('background-color', resting);
    } finally {
      await page.mouse.move(1, 1);
      await page.mouse.up();
    }
  }
  await expect(page.locator('.panel-shell > header')).toHaveCSS('border-bottom-width', '0px');
  await checkPress(navigation.getByRole('link', { name: '先天对照' }));
  await checkPress(navigation.getByRole('link', { name: '当下运气' }));
  await checkPress(precision.getByRole('radio', { name: '按年龄推算' }));
  await checkPress(precision.getByRole('radio', { name: '按出生年份' }));
  await fillBirthDate(page, '1990-03-21');
  await page.getByRole('button', { name: /补录时刻/ }).click();
  await expect(page.getByLabel('出生时刻', { exact: true })).toBeVisible();
  await expect(page.getByText('保留当天所有可能归属', { exact: true })).toHaveCount(0);
  await expect(precision).not.toHaveAttribute('aria-describedby');
  await navigation.getByRole('link', { name: '体质量表' }).click();
  const sex = page.getByRole('radiogroup', { name: '量表所用性别' });
  for (const name of ['男性量表', '女性量表']) {
    const card = sex.getByRole('radio', { name, exact: true });
    const surface = card.locator('.constitution-edition-surface');
    await card.hover();
    const resting = await surface.evaluate(node => getComputedStyle(node).backgroundImage);
    expect(resting).toMatch(/^linear-gradient\(/);
    await page.mouse.down();
    try {
      await waitForAnimations(page);
      await expect(surface).toHaveCSS('background-image', resting);
      await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    } finally { await page.mouse.move(1, 1); await page.mouse.up(); }
  }
  await navigation.getByRole('link', { name: '当下运气' }).click();
  await page.getByRole('link', { name: '原文与释义', exact: true }).click();
  await checkPress(page.getByRole('button', { name: '全年', exact: true }));
});

test('press feedback scales full controls only and leaves text buttons and focus rings unscaled', async ({ page, motionMode }, testInfo) => {
  await page.goto('/src/test/design-foundations.html');
  const primary = page.getByRole('button', { name: '查看原文', exact: true });
  const text = page.getByRole('button', { name: '返回修改', exact: true });
  const segment = page.getByRole('navigation', { name: '视图', exact: true }).getByRole('link', { name: '当下运气', exact: true });
  for (const [target, isText] of [[primary, false], [segment, false], [text, true]]) {
    await target.hover();
    await waitForAnimations(page);
    await expect.poll(() => target.evaluate(element => getComputedStyle(element).transitionProperty.split(',').map(value => value.trim()).includes('transform')))
      .toBe(motionMode === 'full' && !isText && target !== segment);
    const before = await target.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
    await page.mouse.down();
    try {
      await expect.poll(() => target.evaluate(element => {
        const transform = getComputedStyle(element).transform;
        return transform === 'none' ? 1 : Number(transform.match(/matrix\(([^,]+)/)[1]);
      })).toBe(motionMode === 'full' && !isText && target !== segment ? 0.98 : 1);
      if (isText) {
        await expect(target).toHaveCSS('background-color', before.background);
        await expect.poll(() => target.evaluate(element => getComputedStyle(element).color)).not.toBe(before.color);
      } else if (target === segment) {
        await expect(target).toHaveCSS('background-color', before.background);
      } else await expect.poll(() => target.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(before.background);
      await expectMotionDurations(page, testInfo, `press-${isText ? 'text' : 'control'}`);
    } finally { await page.mouse.up(); }
    await expectImmediateFocusRing(page, target);
  }
});
