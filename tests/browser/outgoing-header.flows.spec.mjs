import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

test('a tab transition keeps the old glass scroller below the stationary header and tab bar', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'Requires the outgoing reading decoration.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  const shell = page.locator('.panel-shell'); const main = page.getByRole('main');
  await main.evaluate(node => { node.scrollTop = 164; });
  await expect(shell).toHaveAttribute('data-header-glass', '');
  // Keep the tabs available without relying on how programmatic restoration
  // is classified by the scroll-direction controller.
  await page.getByRole('link', { name: '先天对照', exact: true }).focus();
  await expect(shell).not.toHaveAttribute('data-tabs-hidden');
  await expect(shell).toHaveAttribute('data-header-glass', '');
  await waitForAnimations(page);
  await page.addStyleTag({ content: `
    :is(.panel-shell > .ds-panel-header, .panel-shell__navigation)::after {
      content:''; position:absolute; inset:0; pointer-events:none; background:magenta; z-index:100;
    }
    .panel-shell__content { background:cyan; }
  ` });
  const title = await page.locator('.panel-shell > .ds-panel-header').boundingBox();
  const tabs = await page.locator('.panel-shell__navigation').boundingBox();
  const clip = { x: title.x, y: title.y, width: title.width, height: tabs.y + tabs.height - title.y };
  const reference = await page.screenshot({ clip });
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (document.documentElement.dataset.motionPhase !== 'playing' || document.documentElement.dataset.viewTransition !== 'navigation') return;
      const frames = document.getAnimations().filter(animation => animation.animationName?.startsWith('motion-view-'));
      for (const animation of frames) { animation.pause(); animation.currentTime = 30; }
      window.glassTabFrames = frames; observer.disconnect();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'] });
  });
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await page.waitForFunction(() => window.glassTabFrames?.length >= 2);
  try {
    const actual = await page.screenshot({ clip });
    if (!actual.equals(reference)) {
      await testInfo.attach('tab-glass-before', { body: reference, contentType: 'image/png' });
      await testInfo.attach('tab-glass-playing', { body: actual, contentType: 'image/png' });
    }
    expect(actual.equals(reference), 'Neither old scrolled text nor its background covers the fixed chrome').toBe(true);
  } finally {
    await page.evaluate(() => window.glassTabFrames.forEach(animation => animation.play()));
  }
});
