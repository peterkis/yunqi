import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';
import { fillAnalysisTime } from './time-analysis-helpers.mjs';

test('a completed time analysis slides the pending form into a focused result at the top', async ({ page, motionMode, diagnostics }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/calculate');
  const button = page.getByRole('button', { name: '开始分析', exact: true });
  await expect(button).toBeEnabled();
  await page.evaluate(() => {
    window.timeResultCaptures = [];
    const start = document.startViewTransition;
    if (!start) return;
    document.startViewTransition = function (update) {
      const sample = {
        scope: document.documentElement.dataset.viewTransition,
        outgoing: Boolean(document.querySelector('.specified-time-form button[type="submit"]:disabled')),
        oldHasResult: Boolean(document.querySelector('.drilldown-time-result')),
      };
      window.timeResultCaptures.push(sample);
      const transition = start.call(this, async () => {
        await update();
        sample.glassAtCapture = document.querySelector('.panel-shell').hasAttribute('data-header-glass');
      });
      void transition.ready.then(() => {
        const result = document.querySelector('.drilldown-time-result');
        sample.focusInResult = result?.contains(document.activeElement);
        sample.scroll = document.querySelector('main').scrollTop;
        sample.animations = document.getAnimations().filter(a => a.animationName?.startsWith('workbench-slide-'))
          .map(a => ({ target: a.effect.pseudoElement ?? a.effect.target.id, duration: a.effect.getTiming().duration,
            travel: a.effect.getKeyframes().find(frame => frame.opacity === '0')?.translate }));
      }, () => { sample.skipped = true; });
      return transition;
    };
  });

  // Client-side validation and a rejected request must leave the editable form in place.
  await button.click();
  await expect(page.getByRole('alert')).toContainText('请输入有效');
  diagnostics.allowHttpFailure('/api/v1/yunqi/calculate', 400);
  await fillAnalysisTime(page, '1800-06-19T12:00');
  await button.click();
  await expect(page.getByRole('alert')).toContainText('指定时点分析失败');
  expect(await page.evaluate(() => window.timeResultCaptures)).toEqual([]);

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/v1/yunqi/calculate', async route => { await gate; await route.continue(); });
  try {
    await fillAnalysisTime(page, '2024-01-20T22:07:22');
    await button.press('Enter');
    await expect(page.getByRole('button', { name: '正在分析', exact: true })).toBeDisabled();
    const main = page.getByRole('main');
    await main.evaluate(n => { n.scrollTop = n.scrollHeight; });
    expect(await page.evaluate(() => window.timeResultCaptures)).toEqual([]);
    release();
    const result = page.getByRole('region', { name: '指定时点分析结果' });
    await expect(result.getByRole('status')).toBeFocused();
    await expect(result.locator('time').first()).toHaveAttribute('datetime', '2024-01-20T22:07:22+08:00');
    await waitForAnimations(page);
    expect(await main.evaluate(n => n.scrollTop)).toBe(0);
    const captures = await page.evaluate(() => window.timeResultCaptures);
    if (motionMode === 'full') {
      expect(captures).toHaveLength(1);
      expect(captures[0]).toMatchObject({ scope: 'slide-fade', outgoing: true, oldHasResult: false, glassAtCapture: false,
        focusInResult: true, scroll: 0, animations: expect.arrayContaining([
          { target: '::view-transition-old(workbench-main)', travel: '-30px', duration: 400 },
          { target: 'workbench-content', travel: '30px', duration: 400 },
        ]) });
    } else expect(captures).toEqual([]);
  } finally { release(); }
});

test('an analysis completing during Return preserves the destination and the entry focus', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'Holds the native return update while the real response arrives.');
  await loadCurrent(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.click();
  await expect(page.getByRole('form', { name: '指定时点分析表单' })).toBeVisible();
  await waitForAnimations(page);
  await fillAnalysisTime(page, '2024-02-29T13:05');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/v1/yunqi/calculate', async route => { await held; await route.continue(); });
  try {
    await page.getByRole('button', { name: '开始分析' }).click();
    await expect(page.getByRole('button', { name: '正在分析' })).toBeDisabled();
    await page.evaluate(() => {
      window.returnDirections = [];
      const start = document.startViewTransition;
      document.startViewTransition = function (update) {
        const direction = document.documentElement.dataset.navigationDirection;
        window.returnDirections.push(direction);
        return start.call(this, async () => {
          if (direction === 'backward') await new Promise(resolve => { window.resumeReturn = resolve; });
          await update();
        });
      };
    });
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.waitForFunction(() => typeof window.resumeReturn === 'function', undefined, { polling: 20 });
    const response = page.waitForResponse(r => r.url().endsWith('/api/v1/yunqi/calculate'));
    release();
    expect((await response).ok()).toBe(true);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => window.resumeReturn());
    await expect(entry).toBeFocused();
    expect(await page.evaluate(() => window.returnDirections)).toEqual(['backward']);
  } finally { release(); }
});
