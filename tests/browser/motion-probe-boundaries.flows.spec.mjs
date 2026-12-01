import { test, expect, waitForAnimations } from './fixtures.mjs';

test.describe('automatic motion with an unobserved first animation', () => {
  test.use({ inFlightProbe: true });

  test('a late first spring frame leaves the next real animation eligible for sampling', async ({ page, motionMode }, testInfo) => {
    test.skip(motionMode !== 'full', 'Only standard automatic mode samples moving springs.');
    await page.goto('/yunqi/current/classics');
    const group = page.getByRole('group', { name: '原文范围', exact: true });
    await expect(group).toHaveAttribute('data-indicator-ready', 'true');
    await waitForAnimations(page);
    const observations = [];
    try {
      await group.evaluate(node => {
        // Exercise the rAF-only browser fallback. An empty LoAF observation in
        // a busy runner could independently contain genuine slow-frame evidence.
        const descriptor = Object.getOwnPropertyDescriptor(PerformanceObserver, 'supportedEntryTypes');
        Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', {
          configurable: true, value: PerformanceObserver.supportedEntryTypes.filter(type => type !== 'long-animation-frame'),
        });
        const request = window.requestAnimationFrame.bind(window);
        const start = performance.now();
        window.firstSpringFrame = undefined;
        window.restoreProbeBoundary = () => {
          window.requestAnimationFrame = request;
          if (descriptor) Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', descriptor);
        };
        window.requestAnimationFrame = callback => request(function gate(timestamp) {
          if (timestamp < start + 350) { request(gate); return; }
          window.firstSpringFrame ??= timestamp - start;
          callback(timestamp);
        });
        node.querySelector('button[aria-pressed="false"]').click();
      });
      await expect.poll(() => page.evaluate(() => window.firstSpringFrame)).toBeGreaterThanOrEqual(350);
      await expect(group).toHaveAttribute('data-indicator-animated', 'false');
      const first = await page.evaluate(() => ({
        firstFrame: window.firstSpringFrame,
        cache: sessionStorage.getItem('yunqi-motion-frame-in-flight'),
        mode: document.querySelector('.theme-root').dataset.motion,
      }));
      observations.push(first);
      expect(first.cache).toBeNull();
      expect(first.mode).toBe('full');

      await page.evaluate(() => window.restoreProbeBoundary());
      await group.locator('button[aria-pressed="false"]').click();
      await expect(group).toHaveAttribute('data-indicator-animated', 'false');
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem('yunqi-motion-frame-in-flight')))
        .toMatch(/^(full|frame-in-flight)$/);
      observations.push(await page.evaluate(() => ({
        cache: sessionStorage.getItem('yunqi-motion-frame-in-flight'),
        mode: document.querySelector('.theme-root').dataset.motion,
      })));
    } finally {
      await page.evaluate(() => { window.restoreProbeBoundary?.(); delete window.restoreProbeBoundary; });
      await testInfo.attach('late-first-frame-and-retry', { body: JSON.stringify(observations), contentType: 'application/json' });
    }
  });
});
