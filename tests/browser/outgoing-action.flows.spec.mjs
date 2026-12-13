import { test, expect, waitForAnimations } from './fixtures.mjs';

async function holdReturn(page, scope = 'slide-fade') {
  await page.evaluate(scope => {
    window.heldActionReturn = [];
    const observer = new MutationObserver(() => {
      if (document.documentElement.dataset.motionPhase !== 'playing' ||
          document.documentElement.dataset.viewTransition !== scope) return;
      const frames = document.getAnimations().filter(animation => scope === 'slide-fade'
        ? animation.animationName?.startsWith('workbench-slide-') : animation.animationName?.startsWith('motion-view-'));
      if (frames.length < 2) return;
      for (const frame of frames) { frame.pause(); frame.currentTime = 35; }
      window.heldActionReturn = frames;
      observer.disconnect();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'] });
  }, scope);
}

test('ordinary tab navigation also keeps newly available fixed actions outside the old reading picture', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await page.getByRole('radio', { name: '按出生年份', exact: true }).click();
  await page.getByRole('textbox', { name: '年', exact: true }).fill('1980');
  await page.getByRole('button', { name: '仅按年份对照', exact: true }).click();
  await expect(page.getByRole('button', { name: '开始体质测评', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '当下运气', exact: true }).click();
  await expect(page.locator('.current-annual-grid')).toBeVisible();
  await page.locator('.current-all-stages > summary').click();
  await waitForAnimations(page);
  await page.getByRole('main').evaluate(main => { main.scrollTop = main.scrollHeight; });
  await expect(page.locator('.panel-shell')).toHaveAttribute('data-header-glass', '');
  // The old picture must contain the shown floating control, not a pending observer update.
  await expect(page.locator('.panel-back-to-top')).toHaveAttribute('data-visible', '');
  await expect(page.getByRole('button', { name: '返回顶部', exact: true })).toBeVisible();
  await waitForAnimations(page);
  if (motionMode === 'full') await holdReturn(page, 'navigation');
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  const action = page.getByRole('button', { name: '开始体质测评', exact: true });
  await expect(action).toBeVisible();
  const dock = page.locator('.panel-back-to-top');
  await expect(dock).not.toHaveAttribute('data-visible', '');
  expect(await dock.evaluate(node => getComputedStyle(node).visibility),
    'A route change removes the live return button before the action is painted').toBe('hidden');
  const bounds = await action.boundingBox();
  if (motionMode === 'full') {
    await page.waitForFunction(() => window.heldActionReturn.length >= 2);
    const withPicture = await page.screenshot({ clip: bounds });
    await page.evaluate(() => { document.querySelector('[data-motion-outgoing="navigation"]').style.opacity = '0'; });
    const withoutPicture = await page.screenshot({ clip: bounds });
    await testInfo.attach('tab-action-with-picture', { body: withPicture, contentType: 'image/png' });
    await testInfo.attach('tab-action-without-picture', { body: withoutPicture, contentType: 'image/png' });
    expect(withPicture.equals(withoutPicture), 'A preceding page without actions cannot paint over the destination action').toBe(true);
    await page.evaluate(() => { document.querySelector('[data-motion-outgoing="navigation"]').style.opacity = ''; });
  } else {
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  }
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeVisible();
  await waitForAnimations(page);
});

for (const [theme, height] of [['light', 640], ['dark', 860]]) {
  test(`return from birth classics leaves the fixed assessment action and chrome uncovered in ${theme}`, async ({ page, motionMode }, testInfo) => {
    await page.setViewportSize({ width: 400, height });
    await page.goto('/yunqi/birth');
    if (theme === 'dark') await page.locator('[data-theme-toggle]').click();
    await page.getByRole('radio', { name: '按出生年份', exact: true }).click();
    await page.getByRole('textbox', { name: '年', exact: true }).fill('1980');
    await page.getByRole('button', { name: '仅按年份对照', exact: true }).click();
    const reading = page.getByRole('link', { name: '全部原文', exact: true });
    await reading.click();
    await waitForAnimations(page);
    if (motionMode === 'full') await holdReturn(page);
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await expect(reading).toBeFocused();
    const action = page.getByRole('button', { name: '开始体质测评', exact: true });
    await expect(action).toBeVisible();
    const actionBounds = await action.boundingBox();
    if (motionMode === 'full') {
      await page.waitForFunction(() => window.heldActionReturn.length === 2);
      const evidence = await page.evaluate(() => {
        const main = document.querySelector('main').getBoundingClientRect();
        const host = document.querySelector('[data-motion-outgoing="slide-fade"]');
        return { main: { top: main.top, bottom: main.bottom }, clip: host.style.clipPath,
          focus: document.activeElement.textContent, hostOpacity: getComputedStyle(host).opacity };
      });
      await testInfo.attach('return-action-geometry', { body: JSON.stringify({ ...evidence, actionBounds }, null, 2), contentType: 'application/json' });
      expect(evidence.hostOpacity).toBe('1');
      expect(evidence.main.bottom).toBeLessThan(actionBounds.y);
      const footer = page.locator('.panel-shell__footer');
      // Settle the independent scroll transition while the outgoing picture is held.
      await footer.evaluate(element => Promise.allSettled(element.getAnimations().map(animation => animation.finished)));
      const regions = [
        ['action', actionBounds],
        ['header', await page.locator('.panel-shell > .ds-panel-header').boundingBox()],
      ];
      if (await footer.getAttribute('inert') === null) regions.push(['footer', await footer.boundingBox()]);
      else await expect(footer).not.toBeInViewport();
      const withPicture = [];
      for (const [, clip] of regions) withPicture.push(await page.screenshot({ clip }));
      await page.evaluate(() => { document.querySelector('[data-motion-outgoing="slide-fade"]').style.opacity = '0'; });
      for (const [index, [name, clip]] of regions.entries()) {
        const withoutPicture = await page.screenshot({ clip });
        await testInfo.attach(`${name}-with-picture`, { body: withPicture[index], contentType: 'image/png' });
        await testInfo.attach(`${name}-without-picture`, { body: withoutPicture, contentType: 'image/png' });
        expect(withPicture[index].equals(withoutPicture), `${name} pixels must not be painted by the outgoing page`).toBe(true);
      }
      await page.evaluate(() => { document.querySelector('[data-motion-outgoing="slide-fade"]').style.opacity = ''; });
    } else {
      await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
    }
    // Use actual pointer coordinates while the full-mode slide is still held.
    // The newly published task action must already be visible and usable.
    await page.mouse.click(actionBounds.x + actionBounds.width / 2, actionBounds.y + actionBounds.height / 2);
    await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/yunqi\/constitution/);
    await waitForAnimations(page);
  });
}
