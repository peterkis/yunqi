import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';

async function holdNextReveal(page, time) {
  await page.evaluate(time => {
    window.heldThemeReveal = undefined;
    const observer = new MutationObserver(() => {
      if (document.documentElement.dataset.motionPhase !== 'playing') return;
      const animation = document.getAnimations().find(value => value.animationName === 'theme-circle-reveal');
      if (!animation) return;
      observer.disconnect();
      animation.pause();
      animation.currentTime = time;
      window.heldThemeReveal = animation;
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase', 'data-theme-reveal'] });
  }, time);
}

async function heldFrame(page) {
  await page.waitForFunction(() => window.heldThemeReveal);
  return page.evaluate(() => {
    const animation = window.heldThemeReveal;
    const clip = getComputedStyle(animation.effect.target).clipPath;
    const radius = Number(clip.startsWith('circle(') ? clip.match(/circle\(([-.\d]+)px/)[1] : clip.match(/[Aa]\s*([-.\d]+)/)[1]);
    return { clip, radius, duration: animation.effect.getTiming().duration,
      theme: document.querySelector('.theme-root').dataset.theme };
  });
}

for (const initialTheme of ['light', 'dark']) test(`rapid theme reversal from ${initialTheme} retains the currently revealed circle instead of flashing the committed palette`, async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'This regression observes an interrupted circular reveal.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  if (initialTheme === 'dark') { await click(); await waitForAnimations(page); }
  // This quiet card interior is far outside the small 80ms circle. Keep the
  // browser's real painted pixels as the oracle, alongside its clip geometry.
  const clip = { x: 190, y: 390, width: 20, height: 20 };
  const initial = await page.screenshot({ clip });
  await holdNextReveal(page, 80);
  await click();
  const forward = await heldFrame(page);
  const forwardPixels = await page.screenshot({ clip });
  expect(forwardPixels.equals(initial)).toBe(true);

  await holdNextReveal(page, 10);
  await click();
  const reverse = await heldFrame(page);
  const reversedPixels = await page.screenshot({ clip });
  await testInfo.attach('theme-reversal-frames', { body: JSON.stringify({ forward, reverse }), contentType: 'application/json' });
  await testInfo.attach('theme-before-reverse', { body: forwardPixels, contentType: 'image/png' });
  await testInfo.attach('theme-after-reverse', { body: reversedPixels, contentType: 'image/png' });
  expect(reverse.theme).toBe(initialTheme);
  expect(reversedPixels.equals(initial), 'A second real mouse activation must not replace untouched pixels with the committed palette').toBe(true);
  if (initialTheme === 'light') expect(reverse.radius).toBeLessThanOrEqual(forward.radius);
  else expect(reverse.radius).toBeGreaterThanOrEqual(forward.radius);
  await page.evaluate(() => window.heldThemeReveal.play());
  await waitForAnimations(page);
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  await expect(button).toHaveAttribute('aria-pressed', String(initialTheme === 'dark'));
});

test('successive theme reversals start at the exact visible boundary on every activation', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'This regression observes interrupted circular reveals.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await holdNextReveal(page, 200); await click();
  let previous = await heldFrame(page);
  const sequence = [previous];
  for (const next of ['light', 'dark', 'light', 'dark']) {
    await holdNextReveal(page, 0); await click();
    const start = await heldFrame(page);
    expect(start.theme).toBe(next);
    expect(start.radius, 'Complementary old paint starts at the displayed boundary, with no jump').toBeCloseTo(previous.radius, 2);
    expect(start.duration).toBeGreaterThan(0);
    expect(start.duration).toBeLessThan(600);
    await page.evaluate(() => {
      const animation = window.heldThemeReveal;
      animation.currentTime = animation.effect.getTiming().duration * 0.35;
    });
    previous = await heldFrame(page);
    if (next === 'light') expect(previous.radius).toBeLessThan(start.radius);
    else expect(previous.radius).toBeGreaterThan(start.radius);
    sequence.push(start, previous);
  }
  await testInfo.attach('successive-theme-boundaries', { body: JSON.stringify(sequence), contentType: 'application/json' });
  await page.evaluate(() => window.heldThemeReveal.play());
  await waitForAnimations(page);
  await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
});

test('reversing after another real keyboard focus keeps the exposed palette instead of reviving an old circle', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'This regression observes dismissal of an interrupted reveal.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await holdNextReveal(page, 80); await click(); await heldFrame(page);
  await page.keyboard.press('Tab');
  // Input ends the previous decoration and releases its picture immediately.
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  const clip = { x: 190, y: 390, width: 20, height: 20 };
  const exposedPixels = await page.screenshot({ clip });
  await holdNextReveal(page, 0); await click();
  const start = await heldFrame(page);
  expect(start.theme).toBe('light');
  expect(start.duration).toBe(600);
  expect(start.radius).toBeCloseTo(Math.hypot(Math.max(box.x + box.width / 2, 400 - box.x - box.width / 2), 640 - box.y - box.height / 2), 2);
  expect((await page.screenshot({ clip })).equals(exposedPixels)).toBe(true);
  await page.evaluate(() => window.heldThemeReveal.play()); await waitForAnimations(page);
});

test.describe('automatic sampling across theme reversals', () => {
  test.use({ inFlightProbe: true });
  test('keeps sampling until the last retargeted circle actually finishes', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Only Automatic with real reveals collects a playback sample.');
    await loadCurrent(page); await waitForAnimations(page);
    const key = 'yunqi-motion-frame-in-flight';
    const cached = () => page.evaluate(key => sessionStorage.getItem(key), key);
    expect(await cached()).toBeNull();
    const button = page.locator('[data-theme-toggle]');
    for (const time of [80, 10, 120]) {
      await holdNextReveal(page, time);
      await button.press('Enter');
      await heldFrame(page);
      // Give the actual rAF observer enough evidence to classify, while the
      // decorative animation remains active rather than a timer guessing it.
      await page.evaluate(async () => {
        for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
      });
      expect(await cached()).toBeNull();
      await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    }
    await page.evaluate(() => window.heldThemeReveal.play());
    await waitForAnimations(page);
    await expect.poll(cached).not.toBeNull();
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'dark');
  });
});
