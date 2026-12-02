import { test, expect, waitForAnimations } from './fixtures.mjs';

// The year responses and browser history are real. Only the outgoing circle is
// held at a visible point so this assertion cannot pass by waiting out its tail.
test('same-area history discards the previous year theme picture before showing restored content', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/year/2024');
  const label = page.locator('.drilldown-annual-summary .drilldown-ganzhi');
  await expect(label).toHaveText('甲辰');
  await page.getByRole('combobox', { name: '分析年份' }).selectOption('2025');
  await expect(label).toHaveText('乙巳');
  await waitForAnimations(page);
  await page.evaluate(() => {
    const record = window.__themeHistory = { frames: [], held: null };
    const shadows = new WeakMap();
    const originalAttach = Element.prototype.attachShadow;
    function attachShadow(options) {
      const shadow = originalAttach.call(this, options);
      if (this.hasAttribute('data-motion-picture')) shadows.set(this, shadow);
      return shadow;
    }
    Element.prototype.attachShadow = attachShadow;
    let frame;
    const inspectPicture = () => {
      if (record.held) return;
      const host = document.querySelector('[data-motion-outgoing="theme"]');
      const animation = host?.firstElementChild?.getAnimations().find(item => item.animationName === 'theme-circle-reveal');
      if (!animation) return;
      animation.pause(); animation.currentTime = 80;
      const shadow = shadows.get(host.firstElementChild);
      record.held = { host, animation, shadowMode: shadow?.mode,
        oldYear: shadow?.querySelector('.drilldown-ganzhi')?.textContent };
    };
    const observer = new MutationObserver(inspectPicture);
    observer.observe(document.body, { childList: true, subtree: true });
    const pop = () => {
      const sample = () => {
        const live = document.querySelector('.drilldown-annual-summary .drilldown-ganzhi')?.textContent;
        record.frames.push({ path: location.pathname, live,
          oldPictureConnected: record.held?.host.isConnected ?? false,
          outgoingCount: document.querySelectorAll('[data-motion-outgoing="theme"]').length,
          phase: document.documentElement.dataset.motionPhase ?? null });
        if (live !== '甲辰' && record.frames.length < 90) frame = requestAnimationFrame(sample);
      };
      frame = requestAnimationFrame(sample);
    };
    window.addEventListener('popstate', pop, { once: true });
    record.restore = () => {
      observer.disconnect(); cancelAnimationFrame(frame);
      if (Element.prototype.attachShadow === attachShadow) Element.prototype.attachShadow = originalAttach;
      window.removeEventListener('popstate', pop);
      if (record.held?.host.isConnected) record.held.animation.play();
    };
  });
  try {
    await page.locator('[data-theme-toggle]').click();
    if (motionMode === 'full') {
      await page.waitForFunction(() => !!window.__themeHistory.held);
      expect(await page.evaluate(() => window.__themeHistory.held.oldYear)).toBe('乙巳');
      expect(await page.evaluate(() => window.__themeHistory.held.shadowMode)).toBe('closed');
    }
    await page.goBack();
    await page.waitForFunction(() => window.__themeHistory.frames.some(frame => frame.live === '甲辰'));
    const evidence = await page.evaluate(() => ({
      frames: window.__themeHistory.frames,
      heldOldYear: window.__themeHistory.held?.oldYear ?? null,
      heldAt: window.__themeHistory.held?.animation.currentTime ?? null,
      theme: document.querySelector('.theme-root')?.dataset.theme,
    }));
    await testInfo.attach('theme-year-pop-first-paint', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    const restored = evidence.frames.find(frame => frame.live === '甲辰');
    expect(restored.path).toBe('/yunqi/year/2024');
    expect(restored.oldPictureConnected, 'The first restored-year paint cannot carry the prior year picture').toBe(false);
    expect(restored.outgoingCount).toBe(0);
    await expect(label).toHaveText('甲辰');
  } finally {
    await page.evaluate(() => window.__themeHistory?.restore());
  }
});

test.describe('theme input playback lifetime', () => {
  test.use({ inFlightProbe: true, motionPreference: 'auto' });

  test('wheel finalizes visible sampling before unrelated hidden-tail work begins', async ({ page, motionMode }, testInfo) => {
    test.skip(motionMode !== 'full', 'The automatic full-motion circle is absent in reduced and off modes');
    await page.setViewportSize({ width: 400, height: 640 });
    await page.goto('/yunqi/birth');
    await expect(page.locator('.birth-entry__head h2')).toBeVisible();
    await waitForAnimations(page);
    expect(await page.evaluate(() => sessionStorage.getItem('yunqi-motion-frame-in-flight'))).toBeNull();
    await page.evaluate(() => {
      const record = window.__themeWheel = { visibleFrames: [], workFrames: 0, beforeWork: null, afterWork: null, done: false };
      let frame;
      const snapshot = () => ({
        outgoingCount: document.querySelectorAll('[data-motion-outgoing="theme"]').length,
        stored: sessionStorage.getItem('yunqi-motion-frame-in-flight'),
        level: document.querySelector('.theme-root')?.dataset.motion,
      });
      const wheel = () => {
        const work = () => {
          record.beforeWork ??= snapshot();
          // Explicit post-input fault injection, not a performance benchmark.
          // Its cost must never be attributed to the dismissed picture.
          const end = performance.now() + 28;
          while (performance.now() < end) { /* Controlled unrelated work. */ }
          record.workFrames += 1;
          if (record.workFrames < 12) frame = requestAnimationFrame(work);
          else { record.afterWork = snapshot(); record.done = true; }
        };
        frame = requestAnimationFrame(work);
      };
      document.addEventListener('wheel', wheel, { once: true, passive: true });
      record.restore = () => { cancelAnimationFrame(frame); document.removeEventListener('wheel', wheel); };
    });
    try {
      await page.locator('[data-theme-toggle]').click();
      await page.evaluate(async () => {
        for (let index = 0; index < 4; index++) {
          await new Promise(resolve => requestAnimationFrame(time => { window.__themeWheel.visibleFrames.push(time); resolve(); }));
        }
      });
      await expect(page.locator('[data-motion-outgoing="theme"]')).toHaveCount(1);
      await page.mouse.wheel(0, -1);
      await page.waitForFunction(() => window.__themeWheel.done);
      const evidence = await page.evaluate(() => ({
        visibleFrames: window.__themeWheel.visibleFrames,
        beforeWork: window.__themeWheel.beforeWork, afterWork: window.__themeWheel.afterWork,
        workFrames: window.__themeWheel.workFrames, injectedWorkMsPerFrame: 28,
      }));
      await testInfo.attach('theme-wheel-playback-lifetime', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
      expect(evidence.workFrames).toBe(12);
      expect(evidence.beforeWork.outgoingCount).toBe(0);
      // A genuinely slow visible beginning may select reduced. Either verdict
      // must be finalized before the injected work and remain unchanged by it.
      expect(['full', 'frame-in-flight']).toContain(evidence.beforeWork.stored);
      expect(evidence.afterWork.stored).toBe(evidence.beforeWork.stored);
      expect(evidence.afterWork.outgoingCount).toBe(0);
      await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', evidence.beforeWork.stored === 'full' ? 'full' : 'reduced');
      await waitForAnimations(page);
    } finally {
      await page.evaluate(() => window.__themeWheel?.restore());
    }
  });
});
