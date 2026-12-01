import { test, expect, expectNoPersonalDataInUrl, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

test.use({ viewport: { width: 400, height: 640 } });

async function compareBirth(page, date) {
  await fillBirthDate(page, date);
  const response = page.waitForResponse(value => value.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole('region', { name: '出生与当前运气对照结果', exact: true })).toBeVisible();
}

async function readingSnapshot(page) {
  await waitForAnimations(page);
  return page.evaluate(() => ({
    key: history.state?.key,
    scope: document.querySelector('.birth-reading-nav [aria-pressed="true"]')?.textContent,
    focus: document.activeElement?.textContent?.trim(),
    headingFocused: document.activeElement?.matches('.classics-card h3'),
  }));
}

for (const action of ['clear', 'replace']) {
  test(`birth ${action} invalidates old history selections without borrowing the next profile's passage`, async ({ page, motionMode, diagnostics }, testInfo) => {
    const visits = [];
    try {
      await page.goto('/yunqi/birth');
      await compareBirth(page, '1990-05-12');
      const reading = page.getByRole('region', { name: '先天原文与释义', exact: true });
      await page.getByRole('link', { name: /^读原文 · .* · 二之气 · 少阴之政$/ }).click();
      await expect(reading.getByRole('heading', { name: '少阴之政·子午之纪·二之气', exact: true })).toBeFocused();
      visits.push({ name: 'old profile', ...await readingSnapshot(page) });
      await page.getByRole('button', { name: '返回', exact: true }).click();
      if (action === 'clear') {
        await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
        await page.getByRole('button', { name: '确认清空', exact: true }).click();
      } else {
        await page.getByRole('button', { name: '修改', exact: true }).click();
      }
      await compareBirth(page, '1991-06-01');
      const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
      const newExcerpt = page.getByRole('link', { name: /^读原文 · .* · 岁水不及$/ });
      await newExcerpt.click();
      const newHeading = reading.getByRole('heading', { name: '岁水不及', exact: true });
      await expect(newHeading).toBeFocused();
      visits.push({ name: 'new profile', ...await readingSnapshot(page) });
      await page.goBack();
      await expect(newExcerpt).toBeVisible();
      await page.goBack();
      await expect(reading).toBeVisible();
      visits.push({ name: 'old history revisited', ...await readingSnapshot(page) });
      expect(visits[2].key, 'Browser Back returns to the old history entry').toBe(visits[0].key);
      expect.soft(visits[2].focus, 'An invalidated visit cannot borrow the next profile\'s last passage focus').not.toBe('岁水不及');
      await expect.soft(reading.getByRole('button', { name: '出生阶段', exact: true }), 'An invalidated visit uses the current profile\'s default reading scope').toHaveAttribute('aria-pressed', 'true');
      expectNoPersonalDataInUrl(page, motionMode);
      expect(await page.evaluate(() => history.state?.usr)).toBeNull();
      expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual(storage);

      await page.goForward();
      await expect(newExcerpt).toBeVisible();
      await page.goForward();
      await expect(newHeading).toBeFocused();
      await expect(reading.getByRole('button', { name: '全年', exact: true })).toHaveAttribute('aria-pressed', 'true');
      visits.push({ name: 'new history restored', ...await readingSnapshot(page) });
      expect(visits[3].key).toBe(visits[1].key);

      // The invalidated visit also loses its old opener; returning from it must
      // not focus the newer visit's excerpt link.
      await page.goBack();
      await expect(newExcerpt).toBeVisible();
      await page.goBack();
      await expect(reading).toBeVisible();
      await page.getByRole('button', { name: '返回', exact: true }).click();
      await expect(page.getByRole('link', { name: '全部原文', exact: true })).toBeFocused();
      expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(2);
    } finally {
      await testInfo.attach(`birth-${action}-cross-session`, { body: JSON.stringify(visits, null, 2), contentType: 'application/json' });
    }
  });
}

for (const action of ['clear', 'replace']) {
  test(`birth ${action} cannot restore an old opener when both profiles share the excerpt`, async ({ page }) => {
    await page.goto('/yunqi/birth');
    await compareBirth(page, '1990-05-12');
    const excerpt = page.getByRole('link', { name: /^读原文 · .* · 二之气 · 少阴之政$/ });
    const back = page.getByRole('button', { name: '返回', exact: true });
    await excerpt.click();
    await back.click();
    await expect(excerpt).toBeFocused();
    if (action === 'clear') {
      await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
      await page.getByRole('button', { name: '确认清空', exact: true }).click();
    } else {
      await page.getByRole('button', { name: '修改', exact: true }).click();
    }
    await compareBirth(page, '1990-05-13');
    await excerpt.click();
    await page.goBack();
    await expect(excerpt).toBeFocused();
    await page.goBack();
    await expect(page.getByRole('region', { name: '先天原文与释义', exact: true })).toBeVisible();
    if (action === 'clear') await back.click();
    else await page.goBack();
    await expect(page.getByRole('link', { name: '全部原文', exact: true })).toBeFocused();
  });
}

for (const back of ['history', 'button']) {
  test(`a stale forward visit returns to all readings via ${back} after reusing its parent entry`, async ({ page }) => {
    await page.goto('/yunqi/birth');
    await compareBirth(page, '1990-05-12');
    const excerpt = page.getByRole('link', { name: /^读原文 · .* · 二之气 · 少阴之政$/ });
    await excerpt.click();
    await expect(page.getByRole('region', { name: '先天原文与释义', exact: true })).toBeVisible();
    await page.goBack();
    await expect(excerpt).toBeFocused();
    await page.getByRole('button', { name: '修改', exact: true }).click();
    await compareBirth(page, '1990-05-13');
    if (back === 'history') await excerpt.focus();
    await page.goForward();
    await expect(page.getByRole('region', { name: '先天原文与释义', exact: true })).toBeVisible();
    if (back === 'history') await page.goBack();
    else await page.getByRole('button', { name: '返回', exact: true }).click();
    const all = page.getByRole('link', { name: '全部原文', exact: true });
    await expect(all).toBeFocused();
    await expect(all).toBeInViewport();
  });
}

for (const { outcome, focusNavigation = false } of [
  { outcome: 'success' }, { outcome: 'success', focusNavigation: true },
  { outcome: 'failure' }, { outcome: 'failure in disclosure' },
]) {
  test(`pending birth replacement pauses the linked questionnaire until ${outcome}${focusNavigation ? ' with navigation focused' : ''}`, async ({ page, diagnostics }) => {
    await page.goto('/yunqi/birth');
    await compareBirth(page, '1990-05-12');
    await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
    const male = page.getByRole('radio', { name: '男性量表', exact: true });
    const choices = page.locator('.constitution-question-screen:visible').getByRole('radio');
    await male.click();
    await expect(choices.first()).toBeVisible();
    const source = page.locator('.constitution-source:visible > summary');
    const main = page.getByRole('main');
    let savedTop;
    if (outcome !== 'success') {
      await choices.first().click();
      await expect(page.locator('.constitution-position:visible')).toHaveText(/1\s*\/\s*26/);
      diagnostics.allowHttpFailure('/api/v1/yunqi/learning/birth-comparison', 503);
    }
    if (outcome === 'failure in disclosure') {
      await source.click();
      await expect(source).toBeFocused();
      await waitForAnimations(page);
      savedTop = await main.evaluate(node => node.scrollTop);
      expect(savedTop).toBeGreaterThan(100);
    }
    await page.getByRole('link', { name: '先天对照', exact: true }).click();
    await page.getByRole('button', { name: '修改', exact: true }).click();
    await fillBirthDate(page, '1991-06-01');
    const held = Promise.withResolvers();
    const arrived = Promise.withResolvers();
    await page.route('**/learning/birth-comparison', async route => {
      arrived.resolve();
      await held.promise;
      if (outcome === 'success') await route.continue();
      else await route.fulfill({ status: 503, json: {} });
    }, { times: 1 });
    try {
      await page.getByRole('button', { name: '确认并对照', exact: true }).click();
      if (outcome !== 'success') await page.getByRole('button', { name: '确认替换', exact: true }).click();
      await arrived.promise;
      await page.goBack();
      await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
      await expect(choices).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: '正在替换出生资料' })).toBeVisible();
      await page.keyboard.press('3');
      const navigation = page.getByRole('link', { name: '体质量表', exact: true });
      if (focusNavigation) {
        await page.keyboard.press('Shift+Tab');
        await expect(navigation).toBeFocused();
      } else if (outcome === 'success') {
        await expect(main).toBeFocused();
      }
      held.resolve();
      if (outcome === 'success') {
        await expect(male).toBeVisible();
        await waitForAnimations(page);
        const heading = page.getByRole('heading', { name: '本次体质测评', exact: true });
        await expect(focusNavigation ? navigation : heading).toBeFocused();
        await page.getByRole('link', { name: '先天对照', exact: true }).click();
        await expect(page.getByRole('group', { name: '出生资料摘要' })).toContainText('1991-06-01');
      } else if (outcome === 'failure in disclosure') {
        await expect(source).toBeFocused();
        await expect(source).toBeInViewport();
        await expect.poll(async () => Math.abs(await main.evaluate(node => node.scrollTop) - savedTop)).toBeLessThanOrEqual(2);
      } else {
        const progress = page.locator('.constitution-position:visible');
        await expect(progress).toHaveText(/1\s*\/\s*26/);
        await page.keyboard.press('3');
        await expect(progress).toHaveText(/2\s*\/\s*26/);
        await page.getByRole('link', { name: '先天对照', exact: true }).click();
        await expect(page.getByRole('group', { name: '出生资料摘要' })).toContainText('1990-05-12');
      }
    } finally {
      held.resolve();
    }
  });
}

for (const operation of ['initial', 'replacement']) {
  test(`birth ${operation} result completed in a hidden tab is fully opaque on its first revisit`, async ({ page, diagnostics }, testInfo) => {
    await page.goto('/yunqi/constitution');
    await page.getByRole('link', { name: '先天对照', exact: true }).click();
    if (operation === 'replacement') {
      await compareBirth(page, '1990-05-12');
      await page.getByRole('button', { name: '修改', exact: true }).click();
    }
    await fillBirthDate(page, operation === 'replacement' ? '1991-06-01' : '1990-05-12');
    let release;
    let signal;
    const held = new Promise(resolve => { release = resolve; });
    const arrived = new Promise(resolve => { signal = resolve; });
    await page.route('**/learning/birth-comparison', async route => {
      signal();
      await held;
      await route.continue();
    }, { times: 1 });
    const response = page.waitForResponse(value => value.url().endsWith('/learning/birth-comparison'));
    try {
      await page.getByRole('button', { name: '确认并对照', exact: true }).click();
      await arrived;
      // Browser Back is available even while the pending edit dialog owns the
      // pointer; the underlying Tab link deliberately remains inert then.
      await page.goBack();
      await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
      await waitForAnimations(page);
      release();
      expect((await response).status()).toBe(200);
      await expect(page.locator('.retained-session[hidden] .birth-input-summary')).toContainText(operation === 'replacement' ? '1991-06-01' : '1990-05-12');
      await expect(page.locator('.retained-session[hidden] .birth-results')).toHaveCount(1);
      const frames = await page.getByRole('link', { name: '先天对照', exact: true }).evaluate(async link => {
        const start = performance.now();
        const frames = [];
        link.click();
        for (let index = 0; index < 12; index += 1) {
          await new Promise(requestAnimationFrame);
          const result = document.querySelector('.retained-session:not([hidden]) .birth-results');
          if (result) frames.push({
            elapsed: performance.now() - start,
            opacity: Number(getComputedStyle(result).opacity),
            reveal: result.hasAttribute('data-reveal'),
            focusInsideResult: result.contains(document.activeElement),
            editSheetPresent: Boolean(document.querySelector('.birth-edit-sheet')),
          });
        }
        return frames;
      });
      await testInfo.attach('birth-hidden-result-revisit-frames', { body: JSON.stringify(frames, null, 2), contentType: 'application/json' });
      expect(frames.length, 'The sample covers painted frames after returning to the result').toBeGreaterThan(0);
      expect.soft(frames.every(frame => frame.opacity === 1), 'A response received while hidden is already legible on every sampled revisit frame').toBe(true);
      expect(frames.every(frame => !frame.editSheetPresent), 'The hidden completed editor must not remount a closing dialog on revisit').toBe(true);
      await expect(page.getByRole('region', { name: '出生与当前运气对照结果', exact: true })).toBeVisible();
      expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(operation === 'replacement' ? 2 : 1);
    } finally {
      release();
    }
  });
}
