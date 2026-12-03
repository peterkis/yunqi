import { expect, loadCurrent, test } from './fixtures.mjs';

test('top tabs keep a two-height reading zone, hide past six pixels and reveal on reversal or keyboard focus', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const tabs = page.getByRole('navigation', { name: '工作台导航' });
  const shell = page.locator('.panel-shell');
  const bar = page.locator('.panel-shell__tabs');
  const layer = page.locator('.panel-shell__nav-surface');
  await expect(tabs).toBeVisible();
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
  await page.evaluate(() => document.fonts.ready);
  const track = await tabs.boundingBox();
  const y = () => main.evaluate(n => n.scrollTop);
  const wheel = async amount => {
    const before = await y();
    await page.mouse.wheel(0, amount);
    await expect.poll(y).toBe(before + amount);
  };
  await main.hover();
  const protectedTop = track.height * 2;
  await main.evaluate((n, pos) => { n.scrollTop = pos; }, protectedTop - 6);
  await expect.poll(y).toBe(protectedTop - 6);
  await wheel(6);
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  // Move deeper using restoration-style scrolling. The tabs stay available.
  const start = protectedTop + 20;
  await main.evaluate((n, pos) => { n.scrollTop = pos; }, start);
  await expect.poll(y).toBe(start);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const anchor = main.locator('.current-overview').first();
  const anchorY = (await anchor.boundingBox()).y;
  const readingHeight = () => main.evaluate(n => n.clientHeight - (parseFloat(getComputedStyle(n).scrollPaddingTop) || 0));
  const viewport = await readingHeight();
  const rowHeight = (await bar.boundingBox()).height;
  for (const distance of [2, 3, 1]) await wheel(distance);
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  await wheel(1);
  await expect(shell).toHaveAttribute('data-tabs-hidden', '');
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
  const moving = motionMode === 'reduced' ? bar : layer;
  await expect(moving).toHaveCSS('transition-duration', motionMode === 'off' ? '0s' : '0.3s');
  if (motionMode !== 'off') {
    await expect(moving).toHaveCSS('transition-property', motionMode === 'full' ? 'transform' : 'opacity');
    await expect(moving).toHaveCSS('transition-timing-function', 'cubic-bezier(0.2, 0.7, 0.3, 1)');
  }
  if (motionMode === 'reduced') {
    await expect(bar).toHaveCSS('opacity', '0');
    await expect(layer).toHaveCSS('transform', 'none');
  } else {
    await expect.poll(async () => (await layer.boundingBox()).y).toBeLessThanOrEqual(track.y - rowHeight);
    await expect(bar).toHaveCSS('opacity', '1');
  }
  expect(await readingHeight()).toBe(viewport + rowHeight);
  expect((await anchor.boundingBox()).y).toBeCloseTo(anchorY - 7, 0);
  const underneath = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('main') != null,
    { x: track.x + 10, y: track.y + track.height / 2 });
  expect(underneath).toBe(true);
  await wheel(-1);
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  await expect(shell).toHaveAttribute('data-header-glass', '');
  expect(await y()).toBeGreaterThan(0);
  await expect(tabs).toHaveCSS('backdrop-filter', /blur\(8px\) saturate\((1\.5|150%)\)/);
  await expect(bar).toHaveCSS('background-image', 'none');
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(bar).toHaveCSS('opacity', '1');
  await wheel(7);
  await expect(shell).toHaveAttribute('data-tabs-hidden', '');
  await main.focus();
  await page.keyboard.press('Shift+Tab');
  const last = tabs.getByRole('link', { name: '体质量表' });
  await expect(last).toBeFocused();
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/constitution/);
  await expect(shell).not.toHaveAttribute('data-header-glass', '');
  await expect.poll(y).toBe(0);
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
});

test('floating tabs use translucent glass only over the scroller and respect contrast preferences', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const tabs = page.getByRole('navigation', { name: '工作台导航' });
  const bar = page.locator('.panel-shell__tabs');
  const shell = page.locator('.panel-shell');
  const active = tabs.getByRole('link', { name: '当下运气' });
  await main.evaluate(node => { node.scrollTop = 188; });
  await expect(shell).toHaveAttribute('data-header-glass', '');
  await expect(tabs).toHaveCSS('backdrop-filter', /^blur\(8px\)/);
  const scroller = await main.boundingBox();
  const track = await tabs.boundingBox();
  expect(track.y).toBeGreaterThanOrEqual(scroller.y);
  expect(track.y + track.height).toBeLessThanOrEqual(scroller.y + scroller.height);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    const fill = await tabs.evaluate(node => {
      const canvas = document.createElement('canvas');
      const paint = canvas.getContext('2d');
      paint.fillStyle = getComputedStyle(node).backgroundColor;
      paint.fillRect(0, 0, 1, 1);
      return paint.getImageData(0, 0, 1, 1).data[3];
    });
    expect(fill).toBeGreaterThan(100);
    expect(fill).toBeLessThan(130);
    await expect(active).toHaveAttribute('aria-current', 'page');
    if (motionMode === 'off') await page.screenshot({ path: testInfo.outputPath('floating-tabs-' + theme + '.png') });
  }
  await page.emulateMedia({ contrast: 'more' });
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
  await expect(bar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.emulateMedia({ contrast: 'no-preference' });
  await expect(tabs).toHaveCSS('backdrop-filter', /^blur\(8px\)/);
  await main.evaluate(node => { node.scrollTop = 0; });
  await expect(shell).not.toHaveAttribute('data-header-glass', '');
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
});

test.describe('scroll tabs with an explicit standard preset', () => {
  test.use({ motionPreference: 'full' });
  test('honours the OS reduce-motion setting while preserving the keyboard path', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Exercises the standard preset with an independent OS setting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 400, height: 640 });
    await loadCurrent(page);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    const main = page.getByRole('main');
    await main.focus();
    await page.keyboard.press('PageDown');
    await expect(page.locator('.panel-shell__tabs')).toHaveCSS('opacity', '0');
    await expect(page.locator('.panel-shell__nav-surface')).toHaveCSS('transform', 'none');
    await page.keyboard.press('Home');
    await expect(page.locator('.panel-shell__tabs')).toHaveCSS('opacity', '1');
  });
});
