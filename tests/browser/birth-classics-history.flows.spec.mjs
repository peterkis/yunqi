import { test, expect, expectNoPersonalDataInUrl, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

test.use({ viewport: { width: 400, height: 640 } });

async function compareBirth(page, date = '1990-05-12') {
  await fillBirthDate(page, date);
  const response = page.waitForResponse(value => value.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole('region', { name: '出生与当前运气对照结果', exact: true })).toBeVisible();
}

test('each birth classics history entry restores its own passage and reading scope', async ({ page, diagnostics, motionMode }, testInfo) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
  const annual = page.getByRole('link', { name: /^读原文 · .* · 岁金太过$/ });
  const period = page.getByRole('link', { name: /^读原文 · .* · 二之气 · 少阴之政$/ });
  const reading = page.getByRole('region', { name: '先天原文与释义', exact: true });
  const annualHeading = reading.getByRole('heading', { name: '岁金太过', exact: true });
  const periodHeading = reading.getByRole('heading', { name: '少阴之政·子午之纪·二之气', exact: true });
  const visits = [];
  const record = async name => {
    await waitForAnimations(page);
    visits.push({ name, ...await page.evaluate(() => ({ key: history.state?.key, focus: document.activeElement?.textContent?.trim(),
      scope: document.querySelector('.birth-reading-nav [aria-pressed="true"]')?.textContent })) });
    expectNoPersonalDataInUrl(page, motionMode);
  };
  try {
    await annual.click();
    await expect(annualHeading).toBeFocused();
    await expect(reading.getByRole('button', { name: '全年', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await record('A');
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await expect(annual).toBeFocused();
    await record('new parent');
    await period.click();
    await expect(periodHeading).toBeFocused();
    await record('B');

    await page.goBack();
    await expect(period).toBeFocused();
    await page.goBack();
    await expect(reading).toBeVisible();
    await record('back to A');
    expect(visits.at(-1).key).toBe(visits[0].key);
    await expect(reading.getByRole('button', { name: '全年', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(annualHeading).toBeFocused();

    // Browser forward must restore B, without turning either entry into the
    // latest selection or repeating the birth comparison request.
    await page.goForward();
    // This parent entry was last left through B. A browser POP restores that
    // entry's recorded control; the page's Return button has its own opener.
    await expect(period).toBeFocused();
    await record('forward to second parent');
    expect(visits.at(-1).key).toBe(visits[1].key);
    await page.goForward();
    await expect(periodHeading).toBeFocused();
    await expect(reading.getByRole('button', { name: '出生阶段', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await record('forward to B');
    expect(visits.at(-1).key).toBe(visits[2].key);
    expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);
    expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual(storage);
    expect(await page.evaluate(() => history.state?.usr)).toBeNull();
  } finally {
    await testInfo.attach('birth-reading-history', { body: JSON.stringify(visits, null, 2), contentType: 'application/json' });
  }
});

for (const action of ['clear', 'replace']) {
  test(`birth ${action} confirmation keeps a full 40px primary hit target`, async ({ page }, testInfo) => {
    await page.goto('/yunqi/birth');
    await compareBirth(page);
    if (action === 'replace') {
      await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
      await page.getByRole('radio', { name: '男性量表', exact: true }).click();
      await expect(page.locator('[data-resume-question]')).toBeFocused();
      await page.keyboard.press('1');
      await expect(page.getByRole('img', { name: /已答 1 \/ 26/ })).toBeVisible();
      await page.getByRole('link', { name: '先天对照', exact: true }).click();
      await page.getByRole('button', { name: '修改', exact: true }).click();
      await fillBirthDate(page, '1991-06-01');
      await page.getByRole('button', { name: '确认并对照', exact: true }).click();
    } else {
      await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
    }
    const dialog = page.getByRole('alertdialog');
    const confirm = dialog.getByRole('button', { name: action === 'clear' ? '确认清空' : '确认替换', exact: true });
    await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused();
    await waitForAnimations(page);
    const modalBounds = await dialog.locator('.birth-impact__window').boundingBox();
    const bounds = await confirm.evaluate(button => {
      const box = button.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      return { ...box.toJSON(), x, y, hits: [-19, 19].map(offset => document.elementFromPoint(x, y + offset) === button) };
    });
    await testInfo.attach(`birth-${action}-hit-area`, { body: JSON.stringify({ ...bounds, modal: modalBounds }, null, 2), contentType: 'application/json' });
    expect.soft(modalBounds, 'The 40px target stays within the centred 280×140 reference window').toEqual({ x: 60, y: 250, width: 280, height: 140 });
    expect.soft(bounds.height, 'Primary confirmation target follows the 40px control minimum').toBeGreaterThanOrEqual(40);
    expect(bounds.hits, 'Both edges of the minimum target belong to the confirmation button').toEqual([true, true]);
    // Use the real pointer at the lower edge, not locator.click() at its centre.
    await page.mouse.click(bounds.x, bounds.y + 19);
    await expect(dialog).toHaveCount(0);
    if (action === 'clear') {
      await expect(page.getByRole('form', { name: '出生运气输入', exact: true })).toBeVisible();
      await expect(page.getByRole('textbox', { name: '年', exact: true })).toHaveValue('');
    } else {
      await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toContainText('1991-06-01');
      await expect(page.getByRole('button', { name: '开始体质测评', exact: true })).toBeVisible();
    }
  });
}
