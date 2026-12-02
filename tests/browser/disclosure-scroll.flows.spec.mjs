import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

// Position an actual trigger within its own scrollport, without asking the
// browser to scroll the page as part of the activation being tested.
async function place(trigger, alignment) {
  return trigger.evaluate((element, edge) => {
    const scroller = element.closest('[data-panel-scroll],main');
    const viewport = scroller.getBoundingClientRect();
    const coveredTop = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
    const rect = element.getBoundingClientRect();
    scroller.scrollTop += edge === 'bottom' ? rect.bottom - viewport.bottom + 24 : rect.top - viewport.top - coveredTop - 32;
    element.focus({ preventScroll: true });
    return scroller.scrollTop;
  }, alignment);
}

async function geometry(trigger) {
  return trigger.evaluate(element => {
    const scroller = element.closest('[data-panel-scroll],main');
    const viewport = scroller.getBoundingClientRect();
    const coveredTop = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
    const panel = element.tagName === 'SUMMARY' ? element.parentElement : document.getElementById(element.getAttribute('aria-controls'));
    const body = panel.getBoundingClientRect();
    return { top: element.getBoundingClientRect().top - viewport.top - coveredTop,
      bottom: body.bottom - viewport.bottom, height: body.height, available: viewport.height - coveredTop, scroll: scroller.scrollTop };
  });
}

test('opening a tall list retains its heading; an inline row already in view stays still', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const summary = page.locator('.current-all-stages > summary');
  const before = await place(summary, 'bottom');
  await summary.press('Enter');
  await expect.poll(async () => Math.abs((await geometry(summary)).top - 8)).toBeLessThanOrEqual(2);
  expect((await geometry(summary)).scroll).toBeGreaterThan(before);
  await expect(summary).toBeFocused();
  const rowId = await page.locator('.current-stage-row button[aria-expanded="false"]').first().getAttribute('aria-controls');
  const row = page.locator(`button[aria-controls="${rowId}"]`);
  const start = await place(row, 'top');
  await row.press('Space');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await waitForAnimations(page);
  const end = await geometry(row);
  expect(end.bottom).toBeLessThan(0);
  expect(Math.abs(start - end.scroll)).toBeLessThanOrEqual(1);
  await expect(row).toBeFocused();
  await row.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  expect(Math.abs(start - (await geometry(row)).scroll)).toBeLessThanOrEqual(1);

  const rail = page.locator('.current-stage-navigation').first().getByRole('button').last();
  await place(rail, 'top');
  await rail.press('Enter');
  await expect(rail).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(async () => (await geometry(rail)).bottom).toBeLessThanOrEqual(0);
  await expect(rail).toBeFocused();
});

test('birth interpretation and nested classics reveal their opening content in the owning scrollport', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照' }).click();
  const matrix = page.getByRole('button', { name: '这些关系怎么读？' }).first();
  await matrix.waitFor();
  await waitForAnimations(page);
  const initial = await place(matrix, 'bottom');
  await matrix.press('Enter');
  await expect.poll(async () => (await geometry(matrix)).scroll).toBeGreaterThan(initial);
  await expect.poll(async () => {
    const g = await geometry(matrix);
    return g.top >= 6 && (g.bottom <= 0 || g.top <= 10);
  }).toBe(true);
  await expect(matrix).toBeFocused();
  await page.getByRole('link', { name: '全部原文' }).click();
  const nested = page.locator('.birth-current-readings > summary');
  await nested.waitFor();
  await waitForAnimations(page);
  const readerStart = await place(nested, 'bottom');
  const main = page.getByRole('main');
  const outerStart = await main.evaluate(el => el.scrollTop);
  await nested.press('Space');
  await expect.poll(async () => (await geometry(nested)).scroll).toBeGreaterThan(readerStart);
  await expect.poll(async () => {
    const g = await geometry(nested);
    return g.top >= 6 && (g.bottom <= 0 || g.top <= 10);
  }).toBe(true);
  expect(await main.evaluate(el => el.scrollTop)).toBe(outerStart);
  await expect(nested).toBeFocused();
});
