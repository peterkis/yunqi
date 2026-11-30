import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

test('page and theme transitions can interrupt each other without losing either action', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'This case interrupts two running native snapshots.');
  await loadCurrent(page);
  await waitForAnimations(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();

  // Dispatch the second input from the first real snapshot's ready promise. This
  // deterministically exercises interruption even on a slow compositor.
  async function interrupt(first, second) {
    return page.evaluate(async ([first, second]) => {
      const original = document.startViewTransition;
      const seen = [];
      document.startViewTransition = function (...args) {
        const transition = original.apply(this, args);
        seen.push(transition);
        return transition;
      };
      try {
        document.querySelector(first).click();
        await seen[0].ready;
        document.querySelector(second).click();
        await Promise.all(seen.map(transition => transition.finished));
        return seen.length;
      } finally {
        document.startViewTransition = original;
      }
    }, [first, second]);
  }
  const theme = '[data-theme-toggle]';
  expect(await interrupt(theme, '.current-more a[href="/yunqi/calculate"]')).toBe(2);
  await expect(page.getByRole('heading', { name: '指定时点分析' })).toBeVisible();
  await expect(page.locator(theme)).toHaveAttribute('aria-pressed', 'true');
  expect(await interrupt('.panel-shell__drilldown button', theme)).toBe(2);
  await expect(entry).toBeVisible();
  await expect(page.locator(theme)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => page.evaluate(() => {
    const { viewTransition, navigationDirection, themeReveal } = document.documentElement.dataset;
    return [viewTransition, navigationDirection, themeReveal].filter(Boolean);
  })).toEqual([]);
});
