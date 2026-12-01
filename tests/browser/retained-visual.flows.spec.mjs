import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

test('outgoing pictures keep hidden session shells without copying their inactive content or changing live drafts', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.locator('.constitution-question-title:visible')).toBeFocused();
  await page.keyboard.press('2');
  await expect(page.locator('.constitution-position:visible')).toHaveAttribute('aria-label', /当前第 2 题/);
  await page.getByRole('link', { name: '当下运气', exact: true }).click();
  await page.getByRole('link', { name: '指定时点', exact: true }).click();
  const year = page.locator('main input[name="year"]');
  await expect(year).toBeVisible();
  await year.fill('2025');
  await waitForAnimations(page);
  const before = await page.evaluate(() => {
    const source = document.querySelector('.theme-root');
    window.retainedOriginals = [...source.querySelectorAll('.retained-session[hidden]')].map(node => ({ node, contents: node.innerHTML }));
    return { total: source.querySelectorAll('*').length,
      hidden: window.retainedOriginals.map(({ node }) => node.querySelectorAll('*').length) };
  });
  expect(before.hidden.length).toBeGreaterThanOrEqual(3);
  expect(before.hidden.every(count => count > 0)).toBe(true);
  if (motionMode === 'full') {
    await page.evaluate(() => {
      const original = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (options) {
        const shadow = original.call(this, options);
        if (this.hasAttribute('data-motion-picture')) window.retainedPicture = shadow;
        return shadow;
      };
      const clone = Node.prototype.cloneNode;
      window.retainedDeepCopies = 0;
      Node.prototype.cloneNode = function (deep) {
        if (deep && this instanceof Element) {
          window.retainedDeepCopies += this.querySelectorAll('.retained-session[hidden] *').length;
          if (this.closest('.retained-session[hidden]')) window.retainedDeepCopies += this.querySelectorAll('*').length + 1;
        }
        return clone.call(this, deep);
      };
      window.restoreRetainedObservation = () => { Element.prototype.attachShadow = original; Node.prototype.cloneNode = clone; };
    });
  }
  await page.locator('[data-theme-toggle]').click();
  const after = await page.evaluate(() => {
    const source = document.querySelector('.theme-root');
    const copy = window.retainedPicture?.querySelector('.theme-root');
    return { unchanged: window.retainedOriginals.every(({ node, contents }) => node.isConnected && node.innerHTML === contents),
      total: source.querySelectorAll('*').length, hiddenCopies: copy ? [...copy.querySelectorAll('.retained-session[hidden]')].map(node => node.childNodes.length) : [],
      deepCopiedHidden: window.retainedDeepCopies ?? 0, copyTotal: copy?.querySelectorAll('*').length,
      year: copy?.querySelector('input[name="year"]')?.value };
  });
  await page.evaluate(() => window.restoreRetainedObservation?.());
  await testInfo.attach('retained-copy-counts', { body: JSON.stringify({ before, after }, null, 2), contentType: 'application/json' });
  expect(after.unchanged).toBe(true);
  if (motionMode === 'full') {
    expect(after.hiddenCopies).toEqual(before.hidden.map(() => 0));
    expect(after.deepCopiedHidden, 'Hidden bodies must never reach a native deep clone, including a parent clone').toBe(0);
    expect(after.copyTotal).toBe(before.total - before.hidden.reduce((sum, count) => sum + count, 0));
    expect(after.year).toBe('2025');
  }
  await expect(year).toHaveValue('2025');
  await waitForAnimations(page);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.getByRole('link', { name: '体质量表', exact: true }).click();
  await expect(page.locator('.constitution-position:visible')).toHaveAttribute('aria-label', /当前第 2 题/);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await page.getByRole('button', { name: '修改', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '月', exact: true })).toHaveValue('05');
  await expect(page.getByRole('textbox', { name: '日', exact: true })).toHaveValue('12');
});
