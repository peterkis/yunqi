import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

async function placeName(name, ratio) {
  await name.evaluate((node, position) => {
    const panel = node.closest('main');
    panel.scrollTop += node.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientHeight * position;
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
    await expect(name).toHaveCSS('background-size', '0px 11px');
    await placeName(name, 0.77);
    await expect(name).toHaveAttribute('data-marked', 'true');
    await expect(name).toHaveCSS('transition-duration', motionMode === 'full' ? '0.8s' : '0s');
    await expect(name).toHaveCSS('background-size', '100% 11px');
    await expect(section.locator('h3[data-marked]')).toHaveCount(1);
    await placeName(name, 0.9);
    await expect(name).toHaveCSS('background-size', '100% 11px');
    await placeName(name, 1.1);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await placeName(name, 0.77);
    await expect(name).toHaveAttribute('data-marked', 'true');
  }
});
