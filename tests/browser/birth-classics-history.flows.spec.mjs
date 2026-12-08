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

async function watchPassageArrival(page, targetKey) {
  await page.evaluate(targetKey => {
    const panel = document.getElementById('yunqi-panel');
    const main = panel.querySelector(':scope > main');
    const footer = panel.querySelector(':scope > footer');
    const grip = panel.querySelector(':scope > .panel-height-grip');
    function measure() {
      const reader = main.querySelector('.birth-classics__readings');
      const heading = reader?.querySelector('h3[tabindex="-1"]');
      if (!heading) return null;
      const currentReadings = reader.querySelector('.birth-current-readings');
      return {
        key: history.state?.key,
        scrollTop: reader.scrollTop,
        scrollLimit: reader.scrollHeight - reader.clientHeight,
        readerHeight: reader.clientHeight,
        footerSpace: panel.clientHeight - main.offsetTop - main.offsetHeight - (grip?.offsetHeight ?? 0),
        footerHidden: footer.hasAttribute('inert'),
        currentReadingsOpen: currentReadings.open,
        openQuotes: reader.querySelectorAll('.classics-card__details[open]').length,
        focused: heading === document.activeElement,
        headingTop: heading.getBoundingClientRect().top - reader.getBoundingClientRect().top,
      };
    }
    const first = new Promise(resolve => {
      function sample() {
        const reader = main.querySelector('.birth-classics__readings');
        if ((targetKey === undefined || history.state?.key === targetKey) &&
            reader?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
          const frame = measure();
          if (frame) return resolve(frame);
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    window.birthPassageLayout = { first, measure };
  }, targetKey);
}

test('each birth classics history entry restores its own passage and reading scope', async ({ page, diagnostics, motionMode }, testInfo) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
  const annual = page.getByRole('link', { name: /^读原文 · .* · 岁金太过$/ });
  const period = page.getByRole('link', { name: /^读原文 · .* · 二之气 · 少阴之政$/ });
  const reading = page.getByRole('region', { name: '先天原文与释义', exact: true });
  const reader = page.getByRole('region', { name: '出生原文阅读区', exact: true });
  const annualHeading = reading.getByRole('heading', { name: '岁金太过', exact: true });
  const periodHeading = reading.getByRole('heading', { name: '少阴之政·子午之纪·二之气', exact: true });
  const visits = [];
  const record = async (name, expectedLayout) => {
    await waitForAnimations(page);
    const visit = await page.evaluate(async check => ({
      key: history.state?.key, focus: document.activeElement?.textContent?.trim(),
      scope: document.querySelector('.birth-reading-nav [aria-pressed="true"]')?.textContent,
      layout: check ? { first: await window.birthPassageLayout.first, settled: window.birthPassageLayout.measure() } : undefined,
    }), expectedLayout !== undefined);
    visits.push({ name, ...visit });
    if (expectedLayout) {
      expect(visit.layout.first).toMatchObject({ ...expectedLayout, focused: true });
      expect(visit.layout.first).toEqual(visit.layout.settled);
      if (expectedLayout.scrollTop === undefined) {
        expect(visit.layout.first.scrollTop).toBeGreaterThan(3);
        expect(Math.abs(visit.layout.first.headingTop)).toBeLessThanOrEqual(1);
      }
    }
    expectNoPersonalDataInUrl(page, motionMode);
  };
  try {
    await annual.click();
    await expect(annualHeading).toBeFocused();
    await expect(reading.getByRole('button', { name: '全年', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await record('A');
    const readTop = () => reader.evaluate(node => node.scrollTop);
    expect(await readTop()).toBeGreaterThan(3);
    await page.keyboard.press('Control+Home');
    await expect.poll(readTop).toBe(0);
    await expect(page.locator('#yunqi-panel > footer')).not.toHaveAttribute('inert');
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await expect(annual).toBeFocused();
    await record('new parent');
    await watchPassageArrival(page);
    await period.click();
    await expect(periodHeading).toBeFocused();
    await record('B', { footerSpace: 0, footerHidden: true });
    const bTop = await readTop() - 12;
    await reader.hover();
    await page.mouse.wheel(0, -12);
    await expect.poll(readTop).toBe(bTop);

    await page.goBack();
    await expect(period).toBeFocused();
    await watchPassageArrival(page);
    await page.goBack();
    await expect(reading).toBeVisible();
    await record('back to A', { scrollTop: 0, footerSpace: 36, footerHidden: false });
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
    await watchPassageArrival(page);
    await page.goForward();
    await expect(periodHeading).toBeFocused();
    await expect(reading.getByRole('button', { name: '出生阶段', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await record('forward to B', { scrollTop: bTop, footerSpace: 0, footerHidden: true });
    expect(visits.at(-1).key).toBe(visits[2].key);
    expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);
    expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual(storage);
    expect(await page.evaluate(() => history.state?.usr)).toBeNull();
  } finally {
    await testInfo.attach('birth-reading-history', { body: JSON.stringify(visits, null, 2), contentType: 'application/json' });
  }
});

test('returning to the bottom of birth classics preserves the position behind return-to-top', async ({ page }, testInfo) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page, '2024-01-20');
  const excerpt = page.locator('.birth-excerpts .birth-passage-link').last();
  await excerpt.click();
  const reader = page.getByRole('region', { name: '出生原文阅读区', exact: true });
  await expect(reader).toHaveAttribute('data-back-to-top-clearance', '');
  await waitForAnimations(page);
  await page.keyboard.press('End');
  const position = () => reader.evaluate(node => ({ top: node.scrollTop, limit: node.scrollHeight - node.clientHeight }));
  await expect.poll(async () => {
    const { top, limit } = await position();
    return top === limit && top > 240;
  }).toBe(true);
  const before = await position();

  await page.goBack();
  await expect(excerpt).toBeFocused();
  await watchPassageArrival(page);
  await page.goForward();
  await expect(reader).toBeVisible();
  const first = await page.evaluate(() => window.birthPassageLayout.first);
  await waitForAnimations(page);
  const after = await position();
  await testInfo.attach('bottom-reading-restoration', {
    body: JSON.stringify({ before, first, after }), contentType: 'application/json',
  });
  expect(first.scrollTop).toBe(before.top);
  expect(first.footerSpace).toBe(0);
  expect(after).toEqual(before);
});

test('birth classics restores expanded readings and their scroll range on the first history frame', async ({ page }, testInfo) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page, '2024-01-20');
  const excerpt = page.locator('.birth-excerpts .birth-passage-link').last();
  await excerpt.click();
  const reader = page.getByRole('region', { name: '出生原文阅读区', exact: true });
  const currentReadings = reader.locator('.birth-current-readings');
  const summary = currentReadings.locator(':scope > summary');
  const scrollLimit = () => reader.evaluate(node => node.scrollHeight - node.clientHeight);
  await waitForAnimations(page);
  const collapsedLimit = await scrollLimit();
  const expandedKey = await page.evaluate(() => history.state.key);

  await summary.press('Enter');
  await expect(currentReadings).toHaveJSProperty('open', true);
  const fullQuote = currentReadings.locator('.classics-card__details').last();
  await fullQuote.locator('summary').click();
  await expect(fullQuote).toHaveJSProperty('open', true);
  // Native details transitions can run on a UA slot outside getAnimations().
  await expect.poll(() => fullQuote.evaluate(node => getComputedStyle(node, '::details-content').opacity)).toBe('1');
  await waitForAnimations(page);
  await page.keyboard.press('End');
  await expect.poll(() => reader.evaluate(node => node.scrollTop === node.scrollHeight - node.clientHeight)).toBe(true);
  const expandedTop = await reader.evaluate(node => node.scrollTop);
  expect(expandedTop).toBeGreaterThan(collapsedLimit);

  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(excerpt).toBeFocused();
  await excerpt.click();
  await expect(currentReadings).toHaveJSProperty('open', false);
  const freshKey = await page.evaluate(() => history.state.key);
  expect(freshKey).not.toBe(expandedKey);
  const freshTop = await reader.evaluate(node => node.scrollTop);
  await page.goBack();
  await expect(excerpt).toBeFocused();

  async function arrival(key, move, expected) {
    await watchPassageArrival(page, key);
    await move();
    const first = await page.evaluate(() => window.birthPassageLayout.first);
    await waitForAnimations(page);
    const settled = await page.evaluate(() => window.birthPassageLayout.measure());
    await testInfo.attach(`birth-disclosure-${key}`, {
      body: JSON.stringify({ collapsedLimit, expected, first, settled }, null, 2), contentType: 'application/json',
    });
    expect(first).toMatchObject({ key, footerSpace: 0, footerHidden: true, ...expected });
    expect(settled).toEqual(first);
  }
  await arrival(expandedKey, () => page.goBack(), {
    scrollTop: expandedTop, scrollLimit: expandedTop, currentReadingsOpen: true, openQuotes: 1,
  });
  await page.goForward();
  await expect(excerpt).toBeFocused();
  await arrival(freshKey, () => page.goForward(), {
    scrollTop: freshTop, scrollLimit: collapsedLimit, currentReadingsOpen: false, openQuotes: 0,
  });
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
