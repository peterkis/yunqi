import { test, expect, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

test.use({ viewport: { width: 400, height: 640 } });

async function committedBirth(page, answered = false) {
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  const compared = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  expect((await compared).status()).toBe(200);
  await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toContainText('1990-05-12');
  if (!answered) return;
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.locator('[data-resume-question]:visible')).toBeVisible();
  await page.keyboard.press('3');
  await expect(page.locator('.constitution-position:visible')).toContainText('1 / 26');
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
}

async function watchCancellation(dialog, themeClickGap) {
  await dialog.evaluate((node, themeClickGap) => {
    const trace = window.__birthCancelTrace = { events: [], frames: [] };
    const nameOf = target => {
      const button = target.closest('button');
      return button?.getAttribute('aria-label') || button?.textContent.trim() || target.tagName;
    };
    for (const type of ['click', 'keydown']) document.addEventListener(type, event => {
      const record = { at: performance.now(), type, key: event.key, name: nameOf(event.target), trusted: event.isTrusted };
      trace.events.push(record);
      if (trace.cancelledAt !== undefined || !node.contains(event.target) ||
          !(type === 'click' && record.name === '取消' || type === 'keydown' && event.key === 'Escape')) return;
      trace.cancelledAt = record.at;
      const sample = () => {
        const elapsed = performance.now() - record.at;
        trace.frames.push({
          elapsed, connected: node.isConnected, open: node.open, modal: node.matches(':modal'),
          inert: node.inert, ariaHidden: node.getAttribute('aria-hidden'),
          pointerEvents: getComputedStyle(node).pointerEvents,
          opacity: Number(getComputedStyle(node.querySelector('.birth-impact__window')).opacity),
          focus: nameOf(document.activeElement),
        });
        if (elapsed < 650) requestAnimationFrame(sample);
        else trace.done = true;
      };
      requestAnimationFrame(sample);
      if (themeClickGap !== undefined) {
        trace.schedule = { targetGap: themeClickGap, targetAt: record.at + themeClickGap };
        const dispatchAtDeadline = () => {
          const remaining = trace.schedule.targetAt - performance.now();
          if (remaining > 0) {
            setTimeout(dispatchAtDeadline, remaining);
            return;
          }
          trace.schedule.callbackAt = performance.now();
          window.__birthCancelThemeClick();
        };
        dispatchAtDeadline();
      }
    }, true);
  }, themeClickGap);
}

function expectReleased(trace, motion) {
  expect(trace.frames.length).toBeGreaterThan(1);
  expect(trace.frames.every(frame => !frame.open && !frame.modal)).toBe(true);
  const retained = trace.frames.filter(frame => frame.connected);
  expect(retained.every(frame => frame.inert && frame.ariaHidden === 'true' && frame.pointerEvents === 'none')).toBe(true);
  if (motion === 'full') expect(retained.some(frame => frame.opacity > 0 && frame.opacity < 1)).toBe(true);
}

for (const gap of [100, 160]) {
  test('cancel releases a trusted theme click after ' + gap + 'ms', async ({ page, diagnostics, motionMode }, testInfo) => {
    await committedBirth(page, true);
    const theme = page.getByRole('button', { name: '切换至深色主题', exact: true });
    const target = await theme.boundingBox();
    await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('关联量表已答的 1 题也将清空。');
    await waitForAnimations(page);
    const cancelTarget = await dialog.getByRole('button', { name: '取消', exact: true }).boundingBox();
    expect(target).not.toBeNull();
    expect(cancelTarget).not.toBeNull();
    let dispatchThemeClick;
    const themeClicked = new Promise((resolve, reject) => {
      dispatchThemeClick = () => page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
        .then(resolve, reject);
    });
    await page.exposeFunction('__birthCancelThemeClick', dispatchThemeClick);
    await watchCancellation(dialog, gap);
    try {
      // Both inputs use trusted coordinates. The capture listener schedules the
      // second from the real cancel event, independently of the first API's
      // post-input tracing/acknowledgement time; no locator can await modal exit.
      await page.mouse.click(cancelTarget.x + cancelTarget.width / 2, cancelTarget.y + cancelTarget.height / 2);
      await themeClicked;
      const clicked = await page.evaluate(() => {
        const trace = window.__birthCancelTrace;
        return { event: trace.events.filter(event => event.type === 'click').at(-1), cancelledAt: trace.cancelledAt };
      });
      expect(clicked.event.trusted).toBe(true);
      expect(clicked.event.at - clicked.cancelledAt).toBeGreaterThanOrEqual(gap);
      expect(clicked.event.at - clicked.cancelledAt).toBeLessThan(280);
      expect(clicked.event.name).toBe('切换至深色主题');
      await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'dark');
      await page.waitForFunction(() => window.__birthCancelTrace.done);
      expectReleased(await page.evaluate(() => window.__birthCancelTrace), motionMode);
      await expect(page.getByRole('button', { name: '切换至浅色主题', exact: true })).toBeFocused();
      await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toContainText('1990-05-12');
      await expect(page.getByRole('button', { name: '继续作答 · 已答 1/26', exact: true })).toBeVisible();
      expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);
    } finally {
      await testInfo.attach('birth-cancel-click-' + gap, {
        body: JSON.stringify({ motionMode, trace: await page.evaluate(() => window.__birthCancelTrace) }, null, 2),
        contentType: 'application/json',
      });
    }
  });
}

test('Escape cancellation immediately restores keyboard use without a late focus reset', async ({ page, motionMode }, testInfo) => {
  await committedBirth(page);
  await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await waitForAnimations(page);
  await watchCancellation(dialog);
  try {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    const trace = await page.evaluate(() => window.__birthCancelTrace);
    const enter = trace.events.find(event => event.key === 'Enter');
    expect(enter.trusted).toBe(true);
    expect(enter.at - trace.cancelledAt).toBeLessThan(280);
    expect(enter.name).toBe('修改');
    await expect(page.getByRole('dialog', { name: '修改出生信息', exact: true })).toBeVisible();
    await page.waitForFunction(() => window.__birthCancelTrace.done);
    expectReleased(await page.evaluate(() => window.__birthCancelTrace), motionMode);
    await expect(page.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
    await expect(page.getByRole('textbox', { name: '年', exact: true })).toHaveValue('1990');
  } finally {
    await testInfo.attach('birth-cancel-keyboard', {
      body: JSON.stringify({ motionMode, trace: await page.evaluate(() => window.__birthCancelTrace) }, null, 2),
      contentType: 'application/json',
    });
  }
});

for (const gap of [20, 600]) {
  test('birth edit reopened after ' + gap + 'ms discards invalid feedback', async ({ page, diagnostics, motionMode }, testInfo) => {
    await committedBirth(page);
    const modify = page.getByRole('button', { name: '修改', exact: true });
    const target = await modify.boundingBox();
    await modify.click();
    const sheet = page.getByRole('dialog', { name: '修改出生信息', exact: true });
    await waitForAnimations(page);
    await sheet.getByRole('textbox', { name: '月', exact: true }).fill('99');
    await expect(sheet.getByRole('textbox', { name: '月', exact: true })).toHaveValue('05');
    await expect(sheet.getByRole('textbox', { name: '月', exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(sheet.getByRole('button', { name: '确认并对照', exact: true })).toBeDisabled();
    await page.evaluate(() => {
      const trace = window.__birthReopenTrace = { events: [] };
      for (const type of ['click', 'keydown']) document.addEventListener(type, event => {
        trace.events.push({ at: performance.now(), type, key: event.key, trusted: event.isTrusted,
          name: event.target.closest('button')?.textContent.trim() });
      }, true);
    });
    try {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(gap);
      await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
      const state = await sheet.evaluate(node => {
        const values = [...node.querySelectorAll('.birth-slot input')].map(input => ({
          value: input.value, invalid: input.getAttribute('aria-invalid'),
        }));
        const state = { open: node.open, values, text: node.querySelector('.birth-entry__preview').textContent };
        window.__birthReopenTrace.reopened = state;
        return state;
      });
      const trace = await page.evaluate(() => window.__birthReopenTrace);
      const escape = trace.events.find(event => event.key === 'Escape');
      const click = trace.events.find(event => event.type === 'click' && event.name === '修改');
      expect(escape.trusted && click.trusted).toBe(true);
      expect(click.at - escape.at).toBeGreaterThanOrEqual(gap);
      if (gap === 20) expect(click.at - escape.at).toBeLessThan(280);
      expect(state.open).toBe(true);
      expect(state.values).toEqual([{ value: '1990', invalid: null }, { value: '05', invalid: null }, { value: '12', invalid: null }]);
      expect(state.text).not.toContain('出生月须为');
      await expect(sheet.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
      await expect(sheet.getByRole('button', { name: '确认并对照', exact: true })).toBeEnabled();
      await page.keyboard.type('1992');
      // The previous sheet's cleanup must not remove this next edit session.
      await page.waitForTimeout(620);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole('textbox', { name: '年', exact: true })).toHaveValue('1992');
      expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);
    } finally {
      await testInfo.attach('birth-edit-reopen-' + gap, {
        body: JSON.stringify({ motionMode, trace: await page.evaluate(() => window.__birthReopenTrace) }, null, 2),
        contentType: 'application/json',
      });
    }
  });
}