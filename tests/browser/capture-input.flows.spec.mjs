import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

test('a real mouse activation remains on its control before any native snapshot could become ready', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'The regression is the preparation window of a running transition.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();
  await waitForAnimations(page);
  const linkBox = await entry.boundingBox();
  const themeBox = await page.locator('[data-theme-toggle]').boundingBox();
  await page.evaluate(() => {
    // Fault injection widens native rendering suppression deterministically.
    // The live-DOM implementation never enters this window; regressing to a
    // document snapshot must still face real browser hit testing, not .click().
    const native = document.startViewTransition.bind(document);
    window.capturePresses = [];
    window.captureWaiting = false;
    document.startViewTransition = update => native(async () => {
      window.captureWaiting = true;
      await new Promise(resolve => { window.releaseCaptureInput = resolve; });
      return update();
    });
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      document.addEventListener(type, event => {
        window.capturePresses.push({ type, tag: event.target.tagName,
          path: event.target.closest('a')?.pathname ?? null, trusted: event.isTrusted });
      }, true);
    }
  });
  try {
    await page.mouse.click(themeBox.x + themeBox.width / 2, themeBox.y + themeBox.height / 2);
    // A timer keeps this oracle running even if native capture suppresses rAF.
    await page.waitForFunction(() => window.captureWaiting || document.documentElement.dataset.motionPhase === 'playing', null, { polling: 5 });
    await page.mouse.click(linkBox.x + linkBox.width / 2, linkBox.y + linkBox.height / 2);
  } finally {
    await page.evaluate(() => window.releaseCaptureInput?.());
  }
  expect(await page.evaluate(() => window.capturePresses.slice(-3))).toEqual([
    { type: 'pointerdown', tag: 'A', path: '/yunqi/calculate', trusted: true },
    { type: 'pointerup', tag: 'A', path: '/yunqi/calculate', trusted: true },
    { type: 'click', tag: 'A', path: '/yunqi/calculate', trusted: true },
  ]);
  await expect(page.getByRole('heading', { name: '指定时点分析' })).toBeVisible();
  const year = page.getByRole('textbox', { name: '年', exact: true });
  const field = await year.boundingBox();
  await page.mouse.click(field.x + field.width / 2, field.y + field.height / 2);
  await expect(year).toBeFocused();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('2025');
  await expect(year).toHaveValue('2025');
  await expect(page.getByRole('textbox', { name: '月', exact: true })).toBeFocused();
});
