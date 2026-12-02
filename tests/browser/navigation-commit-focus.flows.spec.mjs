import { test, expect, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

// Hold delivery of the complete real Service response. The outgoing circle is
// paused at a visible point so stale content cannot pass by reaching its tail.
test('automatic year replace clears the pending-year theme picture before the resolved route paints', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  const currentPath = '**/api/v1/yunqi/learning/current';
  let releaseResponse;
  let receiveResponse;
  const released = new Promise(resolve => { releaseResponse = resolve; });
  const received = new Promise(resolve => { receiveResponse = resolve; });
  await page.route(currentPath, async route => {
    const response = await route.fetch();
    receiveResponse({ status: response.status(), body: await response.json() });
    await released;
    await route.fulfill({ response });
  });
  try {
    await page.goto('/yunqi/year');
    const current = await received;
    expect(current.status).toBe(200);
    expect(current.body.data.facts.year).toBe(2024);
    await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue('');
    await expect(page.getByText('请选择要分析的年份', { exact: true })).toBeVisible();
    await waitForAnimations(page);
    await page.evaluate(() => {
      const record = window.__yearReplace = { frames: [], held: null, recording: false };
      const shadows = new WeakMap();
      const originalAttach = Element.prototype.attachShadow;
      function attachShadow(options) {
        const shadow = originalAttach.call(this, options);
        if (this.hasAttribute('data-motion-picture')) shadows.set(this, shadow);
        return shadow;
      }
      Element.prototype.attachShadow = attachShadow;
      const inspectPicture = () => {
        if (record.held) return;
        const host = document.querySelector('[data-motion-outgoing="theme"]');
        const animation = host?.firstElementChild?.getAnimations().find(item => item.animationName === 'theme-circle-reveal');
        if (!animation) return;
        animation.pause(); animation.currentTime = 80;
        const shadow = shadows.get(host.firstElementChild);
        record.held = { host, animation, shadowMode: shadow?.mode,
          oldValue: shadow?.querySelector('select[aria-label="分析年份"]')?.value,
          oldLabel: shadow?.querySelector('.drilldown-year-selector__value')?.textContent,
          oldPrompt: shadow?.textContent.includes('请选择要分析的年份') ?? false };
      };
      const observer = new MutationObserver(inspectPicture);
      observer.observe(document.body, { childList: true, subtree: true });
      let frame;
      record.start = () => {
        record.recording = true;
        const sample = () => {
          const live = document.querySelector('.drilldown-annual-summary .drilldown-ganzhi')?.textContent ?? null;
          record.frames.push({ path: location.pathname, live,
            selectedYear: document.querySelector('select[aria-label="分析年份"]')?.value,
            oldPictureConnected: record.held?.host.isConnected ?? false,
            outgoingCount: document.querySelectorAll('[data-motion-outgoing="theme"]').length });
          if (record.recording && live !== '甲辰') frame = requestAnimationFrame(sample);
        };
        frame = requestAnimationFrame(sample);
      };
      record.restore = () => {
        record.recording = false; observer.disconnect(); cancelAnimationFrame(frame);
        if (Element.prototype.attachShadow === attachShadow) Element.prototype.attachShadow = originalAttach;
        if (record.held?.host.isConnected) record.held.animation.play();
      };
    });
    await page.locator('[data-theme-toggle]').click();
    if (motionMode === 'full') {
      await page.waitForFunction(() => !!window.__yearReplace.held);
      const held = await page.evaluate(() => ({
        value: window.__yearReplace.held.oldValue, label: window.__yearReplace.held.oldLabel,
        prompt: window.__yearReplace.held.oldPrompt, mode: window.__yearReplace.held.shadowMode,
      }));
      expect(held).toEqual({ value: '', label: '选择年份', prompt: true, mode: 'closed' });
    }
    await page.evaluate(() => window.__yearReplace.start());
    releaseResponse();
    await page.waitForFunction(() => window.__yearReplace.frames.some(frame => frame.live === '甲辰'));
    const evidence = await page.evaluate(() => ({
      frames: window.__yearReplace.frames,
      heldAt: window.__yearReplace.held?.animation.currentTime ?? null,
      theme: document.querySelector('.theme-root')?.dataset.theme,
    }));
    await testInfo.attach('automatic-year-replace-first-paint', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    await testInfo.attach('automatic-year-replace-frame', { body: await page.screenshot(), contentType: 'image/png' });
    // The controlled selector marks React's route commit before year data is
    // ready. History may already have updated the address in an earlier frame.
    const committed = evidence.frames.find(frame => frame.selectedYear === '2024');
    expect(committed, 'The real current response must commit the resolved route').toBeDefined();
    expect(committed.path).toBe('/yunqi/year/2024');
    expect(committed.oldPictureConnected, 'The first resolved-route paint cannot show the pending-year picture').toBe(false);
    expect(committed.outgoingCount).toBe(0);
    await expect(page.locator('.drilldown-annual-summary .drilldown-ganzhi')).toHaveText('甲辰');
  } finally {
    releaseResponse();
    await page.unroute(currentPath);
    await page.evaluate(() => window.__yearReplace?.restore());
  }
});

test('Back restores the pinned assessment entry reached by Tab after the birth version disclosure', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  const comparison = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  expect((await comparison).status()).toBe(200);
  await expect(page.getByRole('region', { name: '出生与当前运气对照结果' })).toBeVisible();
  await waitForAnimations(page);
  const summary = page.locator('summary:visible').filter({ hasText: /^计算说明与版本$/ });
  const start = page.locator('.panel-shell__actions').getByRole('button', { name: '开始体质测评', exact: true });
  await summary.focus();
  await expect(summary).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(start).toBeFocused();
  expect(await start.evaluate(element => document.querySelector('main').contains(element))).toBe(false);
  await waitForAnimations(page);
  const before = await page.evaluate(() => ({
    top: document.querySelector('main').scrollTop,
    tabsHidden: document.querySelector('.panel-shell').hasAttribute('data-tabs-hidden'),
    focus: document.activeElement.textContent,
    inActions: !!document.activeElement.closest('.panel-shell__actions'),
  }));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '本次体质测评', exact: true })).toBeFocused();
  await waitForAnimations(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/yunqi\/birth(?:\?motion=off)?$/);
  await waitForAnimations(page);
  const after = await page.evaluate(() => ({
    top: document.querySelector('main').scrollTop,
    tabsHidden: document.querySelector('.panel-shell').hasAttribute('data-tabs-hidden'),
    focus: document.activeElement.textContent,
    inActions: !!document.activeElement.closest('.panel-shell__actions'),
  }));
  await testInfo.attach('birth-pinned-action-history-focus', { body: JSON.stringify({ before, after }, null, 2), contentType: 'application/json' });
  expect(after.focus).toBe('开始体质测评');
  expect(after.inActions).toBe(true);
  await expect(start).toBeFocused();
  expect(after.top).toBeCloseTo(before.top, 0);
  expect(after.tabsHidden).toBe(before.tabsHidden);
  await expect(summary).not.toBeFocused();

  // The same logical entry changes its label after answering. Its identity
  // must survive the fixed slot unmounting while the questionnaire is active.
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.getByRole('img', { name: /已答 0 \/ 26/ })).toBeVisible();
  await page.keyboard.press('1');
  await expect(page.getByRole('img', { name: /已答 1 \/ 26 题，当前第 2/ })).toBeVisible();
  await page.goBack();
  const resume = page.locator('.panel-shell__actions').getByRole('button', { name: '继续作答 · 已答 1/26', exact: true });
  await expect(resume).toBeFocused();
  await waitForAnimations(page);
  const resumed = await page.evaluate(() => ({
    top: document.querySelector('main').scrollTop,
    focus: document.activeElement.textContent,
    returnKey: document.activeElement.getAttribute('data-return-focus'),
    inActions: !!document.activeElement.closest('.panel-shell__actions'),
  }));
  await testInfo.attach('birth-pinned-action-changed-label', { body: JSON.stringify(resumed, null, 2), contentType: 'application/json' });
  expect(resumed).toMatchObject({ focus: '继续作答 · 已答 1/26', returnKey: 'birth-assessment-entry', inActions: true });
  expect(resumed.top).toBeCloseTo(before.top, 0);
});
