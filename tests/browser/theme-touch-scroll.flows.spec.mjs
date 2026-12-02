import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';

test.use({ hasTouch: true });

async function holdAndObserveTheme(page) {
  await page.evaluate(() => {
    const live = document.querySelector('#workbench-content');
    const record = window.__themeTouch = { events: [], frames: [], held: null, holdAt: 80 };
    const shadows = new WeakMap();
    const originalAttach = Element.prototype.attachShadow;
    function attachShadow(options) {
      const shadow = originalAttach.call(this, options);
      if (this.hasAttribute('data-motion-picture')) shadows.set(this, shadow);
      return shadow;
    }
    Element.prototype.attachShadow = attachShadow;
    const start = performance.now();
    const snapshot = () => {
      const host = record.held?.host;
      const picture = host?.firstElementChild;
      return { at: performance.now() - start, liveTop: live.scrollTop,
        oldTop: record.held?.shadow?.querySelector('#workbench-content')?.scrollTop ?? null,
        oldShown: !!host?.isConnected && getComputedStyle(host).opacity !== '0',
        clip: picture?.isConnected ? getComputedStyle(picture).clipPath : null,
        phase: document.documentElement.dataset.motionPhase ?? null };
    };
    const inspect = () => {
      if (record.held) return;
      const host = document.querySelector('[data-motion-outgoing="theme"]');
      const animation = host?.firstElementChild?.getAnimations().find(item => item.animationName === 'theme-circle-reveal');
      if (!animation) return;
      animation.pause(); animation.currentTime = record.holdAt;
      record.held = { host, animation, shadow: shadows.get(host.firstElementChild) };
    };
    const observer = new MutationObserver(inspect);
    observer.observe(document.body, { childList: true, subtree: true });
    const types = ['touchstart', 'touchmove', 'touchend', 'scroll', 'click'];
    const input = event => record.events.push({ type: event.type, trusted: event.isTrusted,
      target: event.target.id || event.target.nodeName, ...snapshot() });
    for (const type of types) document.addEventListener(type, input, { capture: true, passive: true });
    let frame;
    const sample = () => {
      if (record.held) record.frames.push(snapshot());
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    record.restore = () => {
      cancelAnimationFrame(frame); observer.disconnect();
      for (const type of types) document.removeEventListener(type, input, true);
      if (Element.prototype.attachShadow === attachShadow) Element.prototype.attachShadow = originalAttach;
      if (record.held?.host.isConnected) record.held.animation.play();
    };
  });
}

test('trusted touch scrolling invalidates the old theme picture before moved content paints', async ({ page, context, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  const main = page.locator('#workbench-content');
  expect(await main.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(120);
  await holdAndObserveTheme(page);
  const cdp = await context.newCDPSession(page);
  try {
    await page.locator('[data-theme-toggle]').tap();
    if (motionMode === 'full') {
      await page.waitForFunction(() => !!window.__themeTouch.held);
      expect(await page.evaluate(() => window.__themeTouch.held.shadow.mode)).toBe('closed');
    }
    const box = await main.boundingBox();
    const x = box.x + Math.min(160, box.width / 2);
    const y = Math.min(box.y + box.height - 60, 510);
    const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: point === undefined ? [] : [{ x, y: point, radiusX: 4, radiusY: 4 }],
    });
    const before = await main.evaluate(node => node.scrollTop);
    await touch('touchStart', y);
    for (const offset of [15, 45, 92, 145, 204]) {
      await touch('touchMove', y - offset);
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await touch('touchEnd');
    await expect.poll(() => main.evaluate(node => node.scrollTop)).toBeGreaterThan(before + 80);
    await page.evaluate(async () => {
      for (let index = 0; index < 3; index++) await new Promise(requestAnimationFrame);
    });
    const evidence = await page.evaluate(() => ({
      events: window.__themeTouch.events, frames: window.__themeTouch.frames,
      finalTop: document.querySelector('#workbench-content').scrollTop,
      heldAt: window.__themeTouch.held?.animation.currentTime ?? null,
      theme: document.querySelector('.theme-root').dataset.theme,
    }));
    await testInfo.attach('theme-trusted-touch-scroll', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    expect(evidence.events.some(event => event.type === 'touchmove' && event.trusted)).toBe(true);
    expect(evidence.events.some(event => event.type === 'scroll' && event.trusted)).toBe(true);
    if (motionMode === 'full') {
      const moved = evidence.frames.filter(frame => frame.liveTop > before + 3);
      expect(moved.length, 'The assertion must observe frames after actual browser scrolling').toBeGreaterThan(0);
      expect(moved.filter(frame => frame.oldShown),
        'A held old picture must disappear by the first frame with moved live content').toEqual([]);
    }
    await expect(page.locator('[data-motion-outgoing="theme"]')).toHaveCount(0);
  } finally {
    await page.evaluate(() => window.__themeTouch?.restore());
    await cdp.detach();
  }
});

test('a touch tap reverses the theme from its visible boundary', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'Only standard mode renders a circle to retarget.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  await holdAndObserveTheme(page);
  const radius = clip => Number(clip.startsWith('circle(') ? clip.match(/circle\(([-.\d]+)px/)[1] : clip.match(/[Aa]\s*([-.\d]+)/)[1]);
  try {
    const button = page.locator('[data-theme-toggle]');
    await button.tap();
    await page.waitForFunction(() => !!window.__themeTouch.held);
    const before = await page.evaluate(() => getComputedStyle(window.__themeTouch.held.host.firstElementChild).clipPath);
    await page.evaluate(() => { window.__themeTouch.held = null; window.__themeTouch.holdAt = 0; });
    await button.tap();
    await page.waitForFunction(() => !!window.__themeTouch.held);
    const after = await page.evaluate(() => ({
      clip: getComputedStyle(window.__themeTouch.held.host.firstElementChild).clipPath,
      theme: document.querySelector('.theme-root').dataset.theme,
      events: window.__themeTouch.events,
    }));
    await testInfo.attach('theme-touch-reversal', { body: JSON.stringify({ before, ...after }, null, 2), contentType: 'application/json' });
    expect(after.theme).toBe('light');
    expect(radius(after.clip)).toBeCloseTo(radius(before), 2);
    expect(after.events.filter(event => event.type === 'click' && event.trusted)).toHaveLength(2);
  } finally {
    await page.evaluate(() => window.__themeTouch?.restore());
  }
});
