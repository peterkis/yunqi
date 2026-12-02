import { test, expect, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

test.use({ viewport: { width: 400, height: 640 } });

async function answeredBirthSession(page) {
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  const compared = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  expect((await compared).status()).toBe(200);
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.locator('[data-resume-question]:visible')).toBeVisible();
  await page.keyboard.press('3');
  await expect(page.locator('.constitution-position:visible')).toContainText('1 / 26');
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
}

async function openConfirmation(page, action) {
  if (action === 'clear') {
    await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
  } else {
    await page.getByRole('button', { name: '修改', exact: true }).click();
    await fillBirthDate(page, '1991-06-01');
    await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  }
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('关联量表已答的 1 题也将清空。');
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await waitForAnimations(page);
  const geometry = await dialog.evaluate(node => {
    const window = node.querySelector('.birth-impact__window').getBoundingClientRect();
    return { width: window.width, height: window.height,
      buttons: [...node.querySelectorAll('.birth-impact__actions button')].map(button => {
        const box = button.getBoundingClientRect();
        return { width: box.width, height: box.height };
      }) };
  });
  expect(geometry.width).toBeCloseTo(280, 0);
  expect(geometry.height).toBeCloseTo(140, 0);
  expect(geometry.buttons.every(button => button.height >= 40)).toBe(true);
  return { dialog, geometry };
}

async function recordConfirmationFocus(button) {
  await button.evaluate(control => {
    const dialog = control.closest('.birth-impact');
    const trace = window.__birthConfirmationFocus = { frames: [] };
    control.addEventListener('click', event => {
      trace.trusted = event.isTrusted;
      trace.clickedAt = performance.now();
      const sample = () => {
        const active = document.activeElement;
        const elapsed = performance.now() - trace.clickedAt;
        trace.frames.push({
          elapsed, connected: dialog.isConnected, open: dialog.open, inert: dialog.inert,
          ariaHidden: dialog.getAttribute('aria-hidden'),
          pointerEvents: getComputedStyle(dialog).pointerEvents,
          opacity: Number(getComputedStyle(dialog.querySelector('.birth-impact__window')).opacity),
          text: dialog.querySelector('p').textContent,
          focus: { tag: active?.tagName, label: active?.getAttribute('aria-label'), className: active?.className },
          entryFocused: active === document.querySelector('.birth-entry--inline input[aria-label="年"]'),
          resultFocused: active === document.querySelector('.birth-results > p[tabindex="-1"]'),
          summary: document.querySelector('.birth-input-summary')?.textContent ?? '',
        });
        if (elapsed < 700) requestAnimationFrame(sample);
        else trace.done = true;
      };
      requestAnimationFrame(sample);
    }, { once: true });
  });
}

function expectReleasedConfirmation(trace, effectiveMotion) {
  expect(trace.trusted).toBe(true);
  expect(trace.frames.length).toBeGreaterThan(1);
  expect(trace.frames.every(frame => !frame.open)).toBe(true);
  const retained = trace.frames.filter(frame => frame.connected);
  expect(retained.every(frame => frame.inert && frame.ariaHidden === 'true' && frame.pointerEvents === 'none')).toBe(true);
  expect(retained.every(frame => frame.text.includes('关联量表已答的 1 题也将清空。'))).toBe(true);
  if (effectiveMotion === 'full') {
    expect(retained.some(frame => frame.elapsed < 280 && frame.opacity > 0 && frame.opacity < 1)).toBe(true);
  }
}

for (const action of ['clear', 'replace']) for (const delay of [0, 80]) {
  test(`birth ${action} confirmation survives browser Back after ${delay}ms`, async ({ page, diagnostics, motionMode }, testInfo) => {
    await answeredBirthSession(page);
    const { dialog, geometry } = await openConfirmation(page, action);
    const effectiveMotion = await page.locator('.theme-root').getAttribute('data-motion');
    if (['full', 'reduced', 'off'].includes(motionMode)) expect(effectiveMotion).toBe(motionMode);
    const confirmation = dialog.getByRole('button', { name: action === 'clear' ? '确认清空' : '确认替换', exact: true });
    const replacement = action === 'replace'
      ? page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison')) : undefined;
    // Real click delivery is retained. Browser history interrupts independently
    // of the modal's pointer ownership, as in the Windows reproduction.
    await confirmation.evaluate((button, delay) => {
      const trace = window.__birthConfirmationTrace = { requestedDelay: delay };
      button.addEventListener('click', event => {
        trace.trusted = event.isTrusted;
        trace.clickedAt = performance.now();
        setTimeout(() => history.back(), delay);
      }, { once: true });
      window.addEventListener('popstate', () => { trace.poppedAt = performance.now(); }, { once: true });
    }, delay);
    try {
      await confirmation.click();
      await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
      if (replacement) expect((await replacement).status()).toBe(200);
      await expect(page.getByRole('radio', { name: '男性量表', exact: true })).not.toBeChecked();
      await expect(page.locator('.constitution-position:visible')).toHaveCount(0);
      await page.goForward();
      await expect(page).toHaveURL(/\/yunqi\/birth(?:\?motion=off)?$/);
      if (action === 'clear') {
        await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toHaveCount(0);
        await expect(page.getByRole('form', { name: '出生运气输入', exact: true })).toBeVisible();
      } else {
        await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toContainText('1991-06-01');
      }
      expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(action === 'clear' ? 1 : 2);
      const trace = await page.evaluate(() => window.__birthConfirmationTrace);
      expect(trace.trusted).toBe(true);
      expect(trace.poppedAt - trace.clickedAt).toBeGreaterThanOrEqual(0);
      if (effectiveMotion === 'full') expect(trace.poppedAt - trace.clickedAt).toBeLessThan(280);
    } finally {
      await testInfo.attach('birth-confirmation-interruption', {
        body: JSON.stringify({ action, effectiveMotion, geometry, trace: await page.evaluate(() => window.__birthConfirmationTrace) }, null, 2),
        contentType: 'application/json',
      });
    }
  });
}

test('a completed clear keeps its visual exit and then focuses the fresh input', async ({ page }, testInfo) => {
  await answeredBirthSession(page);
  const { dialog, geometry } = await openConfirmation(page, 'clear');
  const effectiveMotion = await page.locator('.theme-root').getAttribute('data-motion');
  const confirmation = dialog.getByRole('button', { name: '确认清空', exact: true });
  await recordConfirmationFocus(confirmation);
  try {
    await confirmation.click();
    await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
    await page.waitForFunction(() => window.__birthConfirmationFocus.done);
    const trace = await page.evaluate(() => window.__birthConfirmationFocus);
    expectReleasedConfirmation(trace, effectiveMotion);
    if (effectiveMotion === 'full') expect(trace.frames.some(frame => frame.connected && frame.entryFocused)).toBe(true);
    await expect(page.locator('.birth-impact')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
  } finally {
    await testInfo.attach('birth-clear-confirmation-focus', {
      body: JSON.stringify({ effectiveMotion, geometry, trace: await page.evaluate(() => window.__birthConfirmationFocus) }, null, 2),
      contentType: 'application/json',
    });
  }
});

test('a fast replacement focuses its result while confirmed pixels finish exiting', async ({ page }, testInfo) => {
  await answeredBirthSession(page);
  const { dialog, geometry } = await openConfirmation(page, 'replace');
  const effectiveMotion = await page.locator('.theme-root').getAttribute('data-motion');
  const confirmation = dialog.getByRole('button', { name: '确认替换', exact: true });
  await recordConfirmationFocus(confirmation);
  const replacement = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison'));
  try {
    await confirmation.click();
    expect((await replacement).status()).toBe(200);
    await expect(page.getByRole('group', { name: '出生资料摘要', exact: true })).toContainText('1991-06-01');
    await expect(page.locator('.birth-results > p[tabindex="-1"]')).toBeFocused();
    await page.waitForFunction(() => window.__birthConfirmationFocus.done);
    const trace = await page.evaluate(() => window.__birthConfirmationFocus);
    expectReleasedConfirmation(trace, effectiveMotion);
    const delivered = trace.frames.find(frame => frame.summary.includes('1991-06-01'));
    expect(delivered).toBeDefined();
    expect(delivered.resultFocused).toBe(true);
    if (effectiveMotion === 'full') {
      expect(delivered.elapsed).toBeLessThan(280);
      expect(delivered.connected).toBe(true);
    }
    await expect(page.locator('.birth-impact')).toHaveCount(0);
    await expect(page.locator('.birth-results > p[tabindex="-1"]')).toBeFocused();
  } finally {
    await testInfo.attach('birth-replace-confirmation-focus', {
      body: JSON.stringify({ effectiveMotion, geometry, trace: await page.evaluate(() => window.__birthConfirmationFocus) }, null, 2),
      contentType: 'application/json',
    });
  }
});
