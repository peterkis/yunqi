import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

test('the fixed title blurs real scrolling content, keeps its actions sharp and restores the jade surface at the top', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const shell = page.locator('.panel-shell');
  const header = shell.locator(':scope > header');
  const main = page.getByRole('main');
  const overview = main.locator('.current-overview');
  const glass = () => header.evaluate(n => getComputedStyle(n, '::before').opacity);
  const top = await overview.boundingBox();
  const fixed = await header.boundingBox();
  const scrollLimit = () => main.evaluate(n => n.scrollHeight - n.clientHeight);
  const limit = await scrollLimit();
  expect(await glass()).toBe('0');
  await main.hover();
  await page.mouse.wheel(0, 24);
  await expect(shell).toHaveAttribute('data-header-glass', '');
  await expect.poll(glass).toBe('1');
  expect(await scrollLimit()).toBe(limit);
  expect((await overview.boundingBox()).y).toBeCloseTo(top.y - 24, 0);
  expect((await main.boundingBox()).y).toBe(fixed.y);
  expect(await header.boundingBox()).toEqual(fixed);

  await main.evaluate(n => { n.scrollTop = 164; });
  const toggle = header.getByRole('button', { name: '切换至深色主题' });
  const hit = await toggle.evaluate(n => {
    const { x, y, width, height } = n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  expect(hit).toBe(true);
  // The real overview is behind this unlettered part of the title bar.
  const clip = { x: fixed.x + 180, y: fixed.y + 12, width: 60, height: 24 };
  expect(await overview.evaluate((n, point) =>
    document.elementsFromPoint(point.x + 20, point.y + 10).some(element => n.contains(element)), clip)).toBe(true);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await toggle.click();
    await waitForAnimations(page);
    expect(await header.evaluate(n => getComputedStyle(n, '::before').backdropFilter)).toContain('blur(12px)');
    await testInfo.attach('fixed-header-' + theme, { body: await header.screenshot(), contentType: 'image/png' });
    // Put a repeatable edge on the *scrolling layer*. Different rasters with
    // the optical filter toggled prove that the title samples content underneath.
    const stripe = await page.addStyleTag({ content:
      '.current-overview { position:relative } .current-overview::after { content:""; position:absolute; inset:0; pointer-events:none; z-index:50; background:repeating-linear-gradient(90deg,#fff 0 8px,#000 8px 16px); }' });
    const frosted = await page.screenshot({ clip });
    const disableBlur = await page.addStyleTag({ content: '.panel-shell > .ds-panel-header::before { backdrop-filter:none !important; }' });
    const sharp = await page.screenshot({ clip });
    expect(frosted.equals(sharp), 'Backdrop blur changes pixels within a stationary header').toBe(false);
    await disableBlur.evaluate(n => n.remove());
    await stripe.evaluate(n => n.remove());
  }
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await header.evaluate(n => getComputedStyle(n, '::before').backdropFilter)).toBe('none');
  await main.evaluate(n => { n.scrollTop = 0; });
  await expect(shell).not.toHaveAttribute('data-header-glass', '');
  await expect.poll(glass).toBe('0');
  expect((await overview.boundingBox()).y).toBe(top.y);
  expect(await header.boundingBox()).toEqual(fixed);
});

test('a scrolled page snapshot stays below the fixed title throughout forward and return transitions', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'Requires the outgoing slide picture');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();
  await waitForAnimations(page);
  await expect(page.locator('.panel-shell')).toHaveAttribute('data-header-glass', '');
  // A constant foreground patch makes even a partly transparent page snapshot
  // covering the title measurable, independent of the old and new text colors.
  await page.addStyleTag({ content: '.panel-shell > header::after { content:""; position:absolute; top:12px; left:182px; width:42px; height:22px; background:#127849; }' });
  const clip = { x: 188, y: 16, width: 26, height: 12 };
  const expected = await page.screenshot({ clip });
  await page.evaluate(() => {
    const seen = new WeakSet();
    const observer = new MutationObserver(() => {
      const root = document.documentElement;
      const picture = document.querySelector('[data-motion-outgoing="slide-fade"]');
      if (root.dataset.motionPhase !== 'playing' || !picture || seen.has(picture)) return;
      seen.add(picture);
      for (const animation of document.getAnimations().filter(a => ['workbench-slide-in', 'workbench-slide-out'].includes(a.animationName))) {
        animation.pause();
        animation.currentTime = 120;
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'] });
  });
  for (const action of [entry, page.getByRole('button', { name: '返回', exact: true })]) {
    await action.click();
    await page.waitForFunction(() => document.getAnimations().filter(a =>
      ['workbench-slide-in', 'workbench-slide-out'].includes(a.animationName) && a.playState === 'paused').length === 2);
    expect((await page.screenshot({ clip })).equals(expected), 'The stationary foreground is fully visible').toBe(true);
    await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'paused' &&
      ['workbench-slide-in', 'workbench-slide-out'].includes(a.animationName)).forEach(a => a.finish()));
    await waitForAnimations(page);
  }
});
