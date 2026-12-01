import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';
import { expectTextContrast } from './visual-assertions.mjs';

async function placeName(name, ratio) {
  await name.evaluate((node, position) => {
    const panel = node.closest('main');
    const coveredTop = parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0;
    panel.scrollTop += node.getBoundingClientRect().top - panel.getBoundingClientRect().top
      - coveredTop - (panel.clientHeight - coveredTop) * position;
  }, ratio);
}

test('only the current qi and movement names draw at 80% and reset below the scrollport', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  await waitForAnimations(page);
  const main = page.getByRole('main');
  await main.focus();
  await page.keyboard.press('Control+Home');
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(0);

  for (const kind of ['qi', 'movement']) {
    const section = page.locator(`.current-chronicle[data-kind="${kind}"]`);
    const name = section.locator('h3.current-stage-marker');
    await expect(name).toHaveCount(1);
    await expect(name.locator('..').locator('.current-stage-badge')).toHaveCount(1);
    await placeName(name, 1.1);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await placeName(name, 0.87);
    await expect(name).toHaveCSS('background-size', '0px 100%');
    const before = await name.boundingBox();
    await placeName(name, 0.77);
    await expect(name).toHaveAttribute('data-marked', 'true');
    await expect(name).toHaveCSS('transition-duration', motionMode === 'full' ? '0.8s' : '0s');
    await expect(name).toHaveCSS('background-size', '100% 100%');
    const after = await name.boundingBox();
    expect(after).toMatchObject({ x: before.x, width: before.width, height: before.height });
    await expect(section.locator('h3[data-marked]')).toHaveCount(1);
    await placeName(name, 0.9);
    await expect(name).toHaveCSS('background-size', '100% 100%');
    await placeName(name, 1.1);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await placeName(name, 0.77);
    await expect(name).toHaveAttribute('data-marked', 'true');
  }
});

test('returning to the current tab keeps ink below the reading line until the name leaves the panel', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  await waitForAnimations(page);
  const name = page.locator('.current-chronicle[data-kind="qi"] h3.current-stage-marker');
  await placeName(name, 0.7);
  await expect(name).toHaveAttribute('data-marked', 'true');
  await placeName(name, 0.9);
  await waitForAnimations(page);
  await page.getByRole('link', { name: '先天对照' }).click();
  await expect(page.getByRole('form', { name: '出生运气输入' })).toBeVisible();
  await page.getByRole('link', { name: '当下运气' }).click();
  await expect(name).toBeInViewport();
  await expect(name).toHaveAttribute('data-marked', 'true');
  await placeName(name, 1.1);
  await expect(name).not.toHaveAttribute('data-marked', 'true');
  await placeName(name, 0.77);
  await expect(name).toHaveAttribute('data-marked', 'true');
});

test('both current stage badges use the current node color and readable text in each theme', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    await waitForAnimations(page);
    const badges = page.locator('.current-stage-row .current-stage-badge');
    await expect(badges).toHaveText(['当前', '正在此段']);
    // Compare the resolved foreground of the current navigation node with each badge's fill.
    const currentLabel = page.locator('.current-stage-navigation [aria-current="step"] .current-stage-navigation__label').first();
    const color = await currentLabel.evaluate(node => getComputedStyle(node).color);
    for (const badge of await badges.all()) {
      await expect(badge).toHaveCSS('background-color', color);
      await expectTextContrast(badge);
    }
  }
});
