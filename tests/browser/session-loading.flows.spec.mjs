import { test, expect } from './fixtures.mjs';

for (const follow of [false, true]) {
  test(`a delayed birth form preserves skip-link focus ${follow ? 'after jumping to main' : 'before activation'}`, async ({ page }) => {
    const resume = Promise.withResolvers();
    const skip = page.getByRole('link', { name: '跳至主要内容' });
    const main = page.getByRole('main');
    await page.route('**/app/birth-page.ts*', async route => {
      await resume.promise;
      await route.continue();
    }, { times: 1 });
    try {
      await page.goto('/yunqi/birth', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('正在加载页面…')).toBeVisible();
      await skip.focus();
      await expect(skip).toBeFocused();
      if (follow) {
        await page.keyboard.press('Enter');
        await expect(main).toBeFocused();
      }
    } finally {
      resume.resolve();
    }
    await expect(page.getByRole('textbox', { name: '年龄', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(follow ? main : skip).toBeFocused();
    if (!follow) {
      await page.keyboard.press('Enter');
      await expect(main).toBeFocused();
    }
  });
}

test('a delayed first visit does not start a questionnaire after switching away', async ({ page, diagnostics }) => {
  const requested = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const questionnaires = () => diagnostics.requests.filter(r => r.url.endsWith('/constitution/questionnaire'));
  await page.route('**/app/assessment-pages.ts*', async route => {
    requested.resolve();
    await resume.promise;
    await route.continue();
    finished.resolve();
  }, { times: 1 });
  await page.goto('/yunqi/current');
  await expect(page.locator('.current-all-stages')).toBeVisible();
  await expect(page.locator('.retained-session:not([hidden])')).toHaveCSS('display', 'contents');
  const tab = name => page.getByRole('link', { name, exact: true });
  try {
    await tab('体质量表').focus();
    await requested.promise;
    expect(questionnaires()).toHaveLength(0);
    await tab('体质量表').press('Enter');
    await expect(page.getByText('正在加载页面…')).toBeVisible();
    await tab('先天对照').click();
    await expect(page.getByRole('textbox', { name: '年龄' })).toBeFocused();
  } finally {
    resume.resolve();
  }
  await finished.promise;
  await page.waitForLoadState('networkidle');
  expect(questionnaires()).toHaveLength(0);
  await expect(page.getByRole('textbox', { name: '年龄' })).toBeFocused();
  await tab('体质量表').click();
  await expect(page.getByRole('radio', { name: '男性量表' })).toBeVisible();
  expect(questionnaires()).toHaveLength(1);
});
