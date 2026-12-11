import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate, expectBirthComparison } from './birth-helpers.mjs';
import { observeViewTransitions } from './motion-helpers.mjs';

// Observe both real surfaces when playback starts. Reading timings after the
// click alone could miss a skipped or already-finished decoration.
async function sampleSlides(page) {
  await page.evaluate(() => {
    window.slideSamples = [];
    const root = document.documentElement;
    const observed = new WeakSet();
    const sample = () => {
      if (root.dataset.motionPhase !== 'playing' || root.dataset.viewTransition !== 'slide-fade') return;
      const live = document.getElementById('workbench-content').getAnimations()
        .find(animation => animation.animationName === 'workbench-slide-in');
      if (!live || observed.has(live)) return;
      observed.add(live);
      const outgoing = document.querySelector('[data-motion-outgoing="slide-fade"]');
      const frames = document.getAnimations().filter(animation =>
        animation.animationName?.startsWith('workbench-slide-')).map(animation => {
          const timing = animation.effect.getComputedTiming();
          const frame = animation.effect.getKeyframes().find(key => key.opacity === '0');
          const target = animation.effect.target;
          return { name: animation.animationName, target: target.hasAttribute('data-motion-picture') ? 'outgoing-picture' : target.id,
            duration: timing.duration, translate: frame.translate, easing: frame.easing };
        });
      window.slideSamples.push({ direction: root.dataset.navigationDirection, frames,
        outgoingInert: outgoing.inert && outgoing.getAttribute('aria-hidden') === 'true' && getComputedStyle(outgoing).pointerEvents === 'none',
        names: [...document.querySelectorAll('.panel-shell > .ds-panel-header, .panel-shell__tabs, .panel-shell__footer')]
          .map(el => getComputedStyle(el).viewTransitionName) });
    };
    new MutationObserver(sample).observe(root, { attributes: true, attributeFilter: ['data-motion-phase'] });
  });
}

async function expectSlide(page, direction, count, motionMode) {
  await waitForAnimations(page);
  if (motionMode !== 'full') {
    expect(await page.evaluate(() => window.slideSamples)).toEqual([]);
    return;
  }
  await expect.poll(() => page.evaluate(() => window.slideSamples.length)).toBe(count);
  const result = await page.evaluate(() => window.slideSamples.at(-1));
  expect(result.direction).toBe(direction);
  expect(result.outgoingInert).toBe(true);
  expect(result.names.every(name => name === 'none')).toBe(true);
  for (const [name, target, distance] of [
    ['workbench-slide-out', 'old', direction === 'forward' ? -30 : 30],
    ['workbench-slide-in', 'new', direction === 'forward' ? 30 : -30],
  ]) {
    const animation = result.frames.find(frame => frame.name === name);
    expect(animation).toMatchObject({ target: target === 'old' ? 'outgoing-picture' : 'workbench-content', duration: 400,
      translate: `${distance}px`, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }
}

for (const [label, heading, width, height, turnAt] of [
  ['指定时点', '指定时点分析', 390, 844, 0.3], ['年度详情', '选择运气年', 1440, 900, 0.7],
]) {
  test(`${label} uses the shared axis for controls and browser history and restores entry focus`, async ({ page, motionMode }, testInfo) => {
    await page.setViewportSize({ width, height });
    await loadCurrent(page);
    const link = page.getByRole('link', { name: label, exact: true });
    const target = page.getByRole('heading', { name: heading, exact: true });
    const main = page.getByRole('main');
    const pictures = page.locator('[data-motion-outgoing="shared-axis"]');
    await link.scrollIntoViewIfNeeded();
    await link.focus();
    await waitForAnimations(page);
    const before = await main.evaluate(node => node.scrollTop);
    await page.evaluate(() => {
      window.axisSamples = [];
      const root = document.documentElement;
      const seen = new WeakSet();
      new MutationObserver(() => {
        if (root.dataset.viewTransition !== 'shared-axis') return;
        const hosts = [...document.querySelectorAll('[data-motion-outgoing="shared-axis"]')];
        if (hosts.length !== 2 || seen.has(hosts[0])) return;
        seen.add(hosts[0]);
        window.axisSamples.push({ direction: root.dataset.navigationDirection,
          layers: hosts.map(host => {
            const animation = host.firstElementChild.getAnimations()[0];
            const { duration, easing } = animation.effect.getTiming();
            return { page: host.dataset.axisPage, duration, easing,
              frames: animation.effect.getKeyframes().map(({ transform, opacity }) => ({ transform, opacity })),
              inert: host.inert && host.getAttribute('aria-hidden') === 'true' && getComputedStyle(host).pointerEvents === 'none' };
          }) });
      }).observe(root, { attributes: true, attributeFilter: ['data-motion-phase'] });
    });
    async function check(direction, count) {
      if (motionMode === 'full') {
        await expect.poll(() => page.evaluate(() => window.axisSamples.length)).toBe(count);
        const last = await page.evaluate(() => window.axisSamples.at(-1));
        const frames = points => direction === 'forward' ? points : [...points].reverse();
        expect(last.direction).toBe(direction);
        expect(last.layers).toEqual([
          { page: 'current', duration: 480, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', inert: true, frames: frames([
            { transform: 'translateX(0%) scale(1)', opacity: '1' }, { transform: 'translateX(-35%) scale(0.96)', opacity: '0.2' },
          ]) },
          { page: 'detail', duration: 480, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', inert: true, frames: frames([
            { transform: 'translateX(100%)' }, { transform: 'translateX(0%)' },
          ]) },
        ]);
      } else expect(await page.evaluate(() => window.axisSamples)).toEqual([]);
      await expect(pictures).toHaveCount(0);
      if (direction === 'backward') {
        await expect(link).toBeFocused();
        expect(Math.abs(before - await main.evaluate(node => node.scrollTop))).toBeLessThanOrEqual(2);
      }
    }
    await link.press('Enter');
    await expect(target).toBeVisible();
    await check('forward', 1);
    await page.goBack();
    await check('backward', 2);
    await page.goForward();
    await expect(target).toBeVisible();
    await check('forward', 3);
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await check('backward', 4);
    // The explicit return pushed the parent. Going back now opens the child.
    await page.goBack();
    await expect(target).toBeVisible();
    await check('forward', 5);
    await page.goForward();
    await check('backward', 6);
    await testInfo.attach('shared-axis-directions', { body: JSON.stringify(await page.evaluate(() => window.axisSamples)), contentType: 'application/json' });
  });

  test(`${label} reverses the same shared-axis pictures when interrupted`, async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Holds real standard-mode animations');
    await page.setViewportSize({ width, height });
    await loadCurrent(page);
    const link = page.getByRole('link', { name: label, exact: true });
    const target = page.getByRole('heading', { name: heading, exact: true });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Animation.enable');
    await link.scrollIntoViewIfNeeded();
    await waitForAnimations(page);
    await observeViewTransitions(page);
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.12 });
    try {
      await link.press('Enter');
      await expect(target).toBeVisible();
      const at = await page.waitForFunction(fraction => {
        const animations = document.getAnimations().filter(animation =>
          animation.effect.target?.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]'));
        if (animations.length !== 2 || animations[0].currentTime < 480 * fraction) return false;
        window.axisPlayback = animations;
        return animations[0].currentTime;
      }, turnAt).then(handle => handle.jsonValue());
      await page.getByRole('button', { name: '返回', exact: true }).click();
      await expect(link).toBeFocused();
      const reversed = await page.evaluate(() => window.axisPlayback.map(animation => ({ rate: animation.playbackRate,
        time: animation.currentTime, connected: animation.effect.target.isConnected })));
      expect(reversed.every(item => item.rate === -1 && item.connected && Math.abs(item.time - at) < 65)).toBe(true);
      await link.press('Enter');
      await expect(target).toBeVisible();
      expect(await page.evaluate(() => window.axisPlayback.every(animation =>
        animation.playbackRate === 1 && animation.effect.target.isConnected))).toBe(true);
      expect(await page.evaluate(() => window.motionTransitions.map(sample => sample.direction)))
        .toEqual(['forward', 'backward', 'forward']);
    } finally {
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
      await cdp.detach();
    }
    await expect(page.locator('[data-motion-outgoing="shared-axis"]')).toHaveCount(0);
  });
}

for (const [edition, embedded] of [['男性量表', false], ['女性量表', true]]) {
  test(`${edition} in ${embedded ? 'birth comparison' : 'constitution'} slides into a focused first question without a history entry`, async ({ page, motionMode }) => {
    await loadCurrent(page);
    await page.getByRole('link', { name: embedded ? '先天对照' : '体质量表', exact: true }).click();
    if (embedded) {
      await fillBirthDate(page, '1990-05-12');
      const response = page.waitForResponse(item => item.url().endsWith('/learning/birth-comparison'));
      await page.getByRole('button', { name: '确认并对照', exact: true }).click();
      await expectBirthComparison(page, (await (await response).json()).data);
      await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
    }
    const card = page.getByRole('radio', { name: edition, exact: true });
    await expect(card).toBeVisible();
    await waitForAnimations(page);
    await sampleSlides(page);
    const before = await page.evaluate(() => [location.href, history.length]);
    if (embedded) await card.press('Space');
    else await card.click();
    await expect(page.locator('.constitution-question-title:visible')).toBeFocused();
    await expectSlide(page, 'forward', 1, motionMode);
    expect(await page.evaluate(() => [location.href, history.length])).toEqual(before);
    await page.keyboard.press('2');
    await expect(page.locator('.constitution-position:visible')).toHaveAttribute('aria-label', /当前第 2 题/);
    await expectSlide(page, 'forward', 1, motionMode);
  });
}

test('specified-time and edition selection use a direct swap when the API is unavailable or the OS requests reduced motion despite Full', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'Exercises explicit full preference only');
  for (const unsupported of [false, true]) {
    await page.addInitScript(unsupported => {
      localStorage.setItem('yunqi-motion', 'full');
      if (unsupported) Object.defineProperty(document, 'startViewTransition', { value: undefined });
    }, unsupported);
    await page.emulateMedia({ reducedMotion: unsupported ? 'no-preference' : 'reduce' });
    await loadCurrent(page);
    await sampleSlides(page);
    const link = page.getByRole('link', { name: '指定时点', exact: true });
    const immediate = await link.evaluate(el => { el.click(); return document.querySelector('.drilldown-time-form') !== null; });
    expect(immediate).toBe(true);
    expect(await page.evaluate(() => window.slideSamples)).toEqual([]);
    await expect(page.locator('[data-motion-outgoing="shared-axis"]')).toHaveCount(0);
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByRole('link', { name: '体质量表', exact: true }).click();
    const edition = page.getByRole('radio', { name: '女性量表', exact: true });
    const questionReady = await edition.evaluate(el => { el.click(); return document.activeElement?.matches('.constitution-question-title'); });
    expect(questionReady).toBe(true);
    expect(await page.evaluate(() => window.slideSamples)).toEqual([]);
  }
});


test('edition selection commits immediately and a detached choice cannot replace the active questionnaire', async ({ page }) => {
  await page.goto('/yunqi/constitution');
  const choices = page.getByRole('radiogroup', { name: '量表所用性别' });
  await expect(choices).toBeVisible();
  const immediatelyReady = await choices.evaluate(group => {
    const [male, female] = group.querySelectorAll('button');
    male.click();
    const ready = document.activeElement?.matches('.constitution-question-title');
    female.click();
    return ready;
  });
  expect(immediatelyReady).toBe(true);
  await expect(page.locator('.constitution-edition-badge:visible')).toHaveText('男性版');
  await expect(page.locator('.constitution-question-title:visible')).toBeFocused();
  await page.keyboard.press('2');
  await expect(page.locator('.constitution-position:visible')).toHaveAttribute('aria-label', /当前第 2 题/);
  await waitForAnimations(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-view-transition');
});

for (const destination of ['指定时点', '全部原文']) {
  test(`reverse slide from ${destination} keeps the title and tabs above both pages on scrolled glass`, async ({ page, motionMode }, testInfo) => {
    test.skip(motionMode !== 'full', 'Checks outgoing decoration compositing');
    await page.setViewportSize({ width: 400, height: 640 });
    if (destination === '指定时点') await loadCurrent(page);
    else {
      await page.goto('/yunqi/birth');
      await fillBirthDate(page, '1990-05-12');
      await page.getByRole('button', { name: '确认并对照', exact: true }).click();
    }
    // Compare the entire chrome, including the navigation row. Opaque markers
    // distinguish a snapshot painting on top from legitimate backdrop blur.
    await page.addStyleTag({ content: `
      :is(.panel-shell > .ds-panel-header, .panel-shell__navigation)::after {
        content: ''; position: absolute; inset: 0; pointer-events: none; background: magenta; z-index: 100;
      }
      .panel-shell__content { background: cyan; }` });
    const link = page.getByRole('link', { name: destination, exact: true });
    await link.scrollIntoViewIfNeeded();
    await link.focus();
    await waitForAnimations(page);
    const title = await page.locator('.panel-shell > .ds-panel-header').boundingBox();
    const tabs = await page.locator('.panel-shell__navigation').boundingBox();
    const clip = { x: title.x, y: title.y, width: title.width, height: tabs.y + tabs.height - title.y };
    const reference = await page.screenshot({ clip });
    await link.click();
    const back = page.getByRole('button', { name: '返回', exact: true });
    await expect(back).toBeVisible();
    await waitForAnimations(page);
    await page.evaluate(sharedAxis => {
      const observer = new MutationObserver(() => {
        if (document.documentElement.dataset.motionPhase !== 'playing') return;
        const frames = document.getAnimations()
          .filter(a => sharedAxis ? a.effect.target?.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]')
            : a.animationName?.startsWith('workbench-slide-'));
        for (const animation of frames) { animation.pause(); animation.currentTime = 30; }
        window.reverseSlide = frames;
        observer.disconnect();
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'] });
    }, destination === '指定时点');
    await back.click();
    await page.waitForFunction(() => window.reverseSlide?.length === 2);
    try {
      const returned = await page.screenshot({ clip });
      if (!returned.equals(reference)) {
        await testInfo.attach('stationary-chrome-before', { body: reference, contentType: 'image/png' });
        await testInfo.attach('stationary-chrome-return', { body: returned, contentType: 'image/png' });
      }
      expect(returned.equals(reference)).toBe(true);
    } finally {
      await page.evaluate(() => window.reverseSlide.forEach(animation => animation.play()));
    }
    await expect(link).toBeFocused();
  });
}

test('birth classics slides in both directions with the same reading position, focus and visible comparison', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  const entry = page.getByRole('link', { name: '全部原文', exact: true });
  await entry.scrollIntoViewIfNeeded();
  await entry.focus();
  await waitForAnimations(page);
  const main = page.getByRole('main');
  const before = await main.evaluate(el => el.scrollTop);
  const entryTop = (await entry.boundingBox()).y;
  expect(before).toBeGreaterThan(0);
  await sampleSlides(page);

  for (const [index, traversal] of ['controls', 'history'].entries()) {
    if (traversal === 'controls') await entry.click();
    else await entry.press('Enter');
    const reading = page.getByRole('region', { name: '出生原文阅读区', exact: true });
    await expect(reading).toBeVisible();
    await expectSlide(page, 'forward', index * 2 + 1, motionMode);
    expect(await reading.evaluate(el => el.scrollTop)).toBe(0);
    await reading.evaluate(el => { el.scrollTop = el.scrollHeight; });

    await page.evaluate(() => {
      const results = document.querySelector('.birth-results');
      // Check opacity at entry, including in fallback modes.
      const observer = new MutationObserver(() => {
        if (results.closest('[hidden]')) return;
        window.returnedBirthOpacity = getComputedStyle(results).opacity;
        observer.disconnect();
      });
      observer.observe(results.closest('.birth-view'), { attributes: true, attributeFilter: ['hidden'] });
    });
    if (traversal === 'controls') await page.getByRole('button', { name: '返回', exact: true }).click();
    else await page.goBack();
    await expect(entry).toBeFocused();
    expect(await page.evaluate(() => window.returnedBirthOpacity)).toBe('1');
    await expectSlide(page, 'backward', index * 2 + 2, motionMode);
    expect(Math.abs(before - await main.evaluate(el => el.scrollTop))).toBeLessThanOrEqual(2);
    expect(Math.abs(entryTop - (await entry.boundingBox()).y)).toBeLessThanOrEqual(2);
  }
  await page.goForward();
  await expect(page.getByRole('region', { name: '出生原文阅读区', exact: true })).toBeVisible();
  await expectSlide(page, 'forward', 5, motionMode);
});
