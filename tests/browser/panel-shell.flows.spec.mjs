import { fillBirthDate, expectBirthDate } from './birth-helpers.mjs';
import { test, expect, loadCurrent, settle, waitForAnimations, screenshot, expectPanelLayout, scanAccessibility } from './fixtures.mjs';
import { expectNotchGeometry } from './consistency-helpers.mjs';

test('annual absolute descriptions remain inside the scrolling content without growing the document', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/yunqi/year/2024');
  const main = page.getByRole('main', { name: '年度详情', exact: true });
  await expect(main.getByRole('heading', { name: '年度概览', exact: true })).toBeVisible();
  await settle(page);
  await page.evaluate(() => document.fonts.ready);
  const phases = main.locator('.drilldown-stage-selector input[type="radio"]');
  await expect(phases).toHaveCount(6);
  // Each phase references its own description. Compact date ranges also
  // contain screen-reader text, and all of it must stay in the scrollport.
  const descriptionsLinked = await phases.evaluateAll(inputs => inputs.map(input => {
    const id = input.getAttribute('aria-describedby');
    return Boolean(id && input.closest('label')?.contains(document.getElementById(id)));
  }));
  expect(descriptionsLinked).toEqual(Array(6).fill(true));
  const descriptions = await main.evaluate(content => [...content.querySelectorAll('.drilldown-stage-selector .visually-hidden')].map(description => ({
    position: getComputedStyle(description).position,
    containingBlockInsideContent: content.contains(description.offsetParent),
  })));
  for (const description of descriptions) {
    expect(description).toEqual({ position: 'absolute', containingBlockInsideContent: true });
  }
  const before = await expectPanelLayout(page);
  const scrollTop = await main.evaluate(content => {
    content.scrollTop = content.scrollHeight;
    return content.scrollTop;
  });
  expect(scrollTop).toBeGreaterThan(0);
  const after = await expectPanelLayout(page);
  expect(before.documentHeight).toBe(900);
  expect(after.documentHeight).toBe(900);
  expect(after.header).toEqual(before.header);
  expect(after.footerHidden).toBe(true);
  expect(after.main.bottom).toBe(after.panel.bottom);
  await testInfo.attach('annual-scroll-containment', { body: JSON.stringify({ descriptions, before, after }, null, 2), contentType: 'application/json' });
  await screenshot(page, testInfo, 'annual-contained-descriptions');
});

test('control-free inquiry content has a named Tab stop, visible focus and keyboard scrolling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/inquiry');
  const main = page.getByRole('main', { name: '问诊规划', exact: true });
  await expect(main.getByRole('heading', { name: '问诊结构化入口', exact: true })).toBeVisible();
  await settle(page);
  await page.evaluate(() => document.fonts.ready);
  await expect(main.locator('button, input, select, textarea, a, [tabindex]')).toHaveCount(0);
  await page.getByRole('button', { name: '返回', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(main).toBeFocused();
  await expect(main).toHaveCSS('outline-width', '2px');
  await expect(main).toHaveCSS('outline-offset', '2px');
  await expect(main).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  await main.evaluate(content => { content.scrollTop = 0; });
  await main.press('PageDown');
  await expect.poll(() => main.evaluate(content => content.scrollTop)).toBeGreaterThan(0);
  await expectPanelLayout(page);
  await page.getByRole('link', { name: '跳至主要内容' }).focus();
  await page.keyboard.press('Enter');
  await expect(main).toBeFocused();
  await expectPanelLayout(page);
  const scan = await scanAccessibility(page);
  await testInfo.attach('inquiry-scroll-axe-results', { body: JSON.stringify(scan, null, 2), contentType: 'application/json' });
  expect(scan.violations).toEqual([]);
  await screenshot(page, testInfo, 'inquiry-keyboard-scroll');
});

for (const viewport of [{ width: 1366, height: 900 }, { width: 400, height: 860 }, { width: 400, height: 640 }]) {
  for (const theme of ['light', 'dark']) {
    test(`panel ${viewport.width}x${viewport.height} ${theme}: fixed shell, notch and keyboard recovery`, async ({ page, diagnostics }, testInfo) => {
      await page.setViewportSize(viewport);
      const responsePromise = page.waitForResponse(response => response.url().endsWith('/learning/current'));
      await loadCurrent(page);
      const { data } = await (await responsePromise).json();
      await settle(page);
      await page.evaluate(() => document.fonts.ready);
      if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
      const before = await expectPanelLayout(page);
      await expect(page.locator('.panel-shell')).not.toHaveCSS('box-shadow', /inset/);
      await expect(page.locator('.panel-shell')).toHaveCSS('border-left-width', '0px');
      await expect(page.getByRole('main')).toHaveCSS('padding-left', '16px');
      await expect(page.getByRole('main')).toHaveCSS('padding-right', '16px');
      const nav = page.getByRole('navigation', { name: '工作台导航', exact: true });
      await expect(nav.getByRole('link')).toHaveText(['当下运气', '先天对照', '体质量表']);
      await expect(nav.locator('[aria-current="page"]')).toHaveText('当下运气');
      for (const control of await page.getByRole('banner').getByRole('button').all()) {
        const bounds = await control.boundingBox();
        expect(bounds.width).toBeGreaterThanOrEqual(32);
        expect(bounds.height).toBeGreaterThanOrEqual(32);
      }
      await expect(page.getByRole('banner')).toContainText('测试版 · 待接入HIS');
      await expect(page.getByRole('banner')).not.toContainText(/就诊人姓名|年龄/);
      await page.getByRole('contentinfo').evaluate(footer => {
        const walker = document.createTreeWalker(footer, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        const fragments = [];
        while (walker.nextNode()) {
          if (!walker.currentNode.textContent.trim()) continue;
          range.selectNodeContents(walker.currentNode);
          fragments.push(...[...range.getClientRects()].filter(rect => rect.width > 0));
        }
        // Only glyphs determine line count. Nested flex boxes and pill padding
        // contribute additional rectangles even when all text shares one line.
        if (!fragments.length || Math.max(...fragments.map(r => r.top)) >= Math.min(...fragments.map(r => r.bottom))) {
          throw new Error('Footer must remain one meta line at 400px');
        }
      });
      // Scroll the content itself and let the footer release its space.
      const main = page.getByRole('main');
      await main.evaluate(main => {
        main.scrollTop = main.scrollHeight;
      });
      const scrolled = await expectPanelLayout(page);
      const scrollTop = await main.evaluate(element => element.scrollTop);
      expect(scrollTop).toBeGreaterThan(0);
      expect(scrolled.header).toEqual(before.header);
      expect(scrolled.navigation).toEqual(before.navigation);
      expect(scrolled.footerHidden).toBe(true);
      expect(scrolled.main.bottom).toBe(scrolled.panel.bottom);
      await screenshot(page, testInfo, 'panel-fixed-regions');
      const url = page.url();
      const storageBefore = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
      const requestCount = diagnostics.requests.length;
      const collapse = page.getByRole('button', { name: '收起为贴顶刘海', exact: true });
      await collapse.focus();
      await page.keyboard.press('Enter');
      const compact = page.getByRole('button', { name: /^速览运气通/ });
      const expand = page.getByRole('button', { name: /^展开运气通/ });
      await expect(compact).toBeFocused();
      await expectNotchGeometry(page, 'compact');
      expect(diagnostics.requests, 'Collapsing suspends current-page refreshes').toHaveLength(requestCount);
      await compact.press('Enter');
      await expect(expand).toBeFocused();
      await expectNotchGeometry(page, 'preview');
      const preview = page.locator('.yqt-notch');
      const step = data.facts.sixQi.steps.find(item => item.index === data.facts.currentStep.index);
      for (const text of [data.facts.stemBranch.ganzhi, `${data.facts.suiYun.element}运${data.facts.suiYun.state}`,
        data.facts.sixQi.sitian, data.facts.sixQi.zaiquan, step.guestQi, data.currentQi.label]) {
        await expect(preview).toContainText(text);
      }
      await expect(page.getByRole('main')).toHaveCount(0);
      await screenshot(page, testInfo, 'panel-notch');
      const scan = await scanAccessibility(page);
      await testInfo.attach('notch-axe-results', { body: JSON.stringify(scan, null, 2), contentType: 'application/json' });
      expect(scan.violations).toEqual([]);
      expect(diagnostics.requests, 'The compact preview remains asleep').toHaveLength(requestCount);
      const wakeResponsePromise = page.waitForResponse(response =>
        response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/v1/yunqi/learning/current');
      await page.keyboard.press('Space');
      await page.setViewportSize(viewport);
      const wakeResponse = await wakeResponsePromise;
      expect(wakeResponse.status()).toBe(200);
      await expect(collapse).toBeFocused();
      await expect(collapse).toHaveCSS('outline-width', '2px');
      await expect(collapse).toHaveCSS('outline-offset', '2px');
      expect(await page.getByRole('main').evaluate(main => main.scrollTop)).toBe(scrollTop);
      await settle(page);
      expect(diagnostics.requests).toHaveLength(requestCount + 1);
      expect(diagnostics.requests.slice(requestCount)).toEqual([
        { method: 'GET', url: wakeResponse.url(), body: null },
      ]);
      expect(page.url()).toBe(url);
      expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual(storageBefore);
      await collapse.click();
      await page.mouse.move(viewport.width / 2, 0);
      await expectNotchGeometry(page, 'preview');
      await expand.click();
      await expect(collapse).toBeFocused();
      await collapse.click();
      await page.reload();
      await page.setViewportSize(viewport);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(expand).toHaveCount(0);
    });
  }
}

test('segments move focus and preserve a birth draft with one reference-clock refresh on wake', async ({ page, diagnostics }) => {
  await loadCurrent(page);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '年龄' })).toBeFocused();
  await expect(page).toHaveTitle('先天对照 · 运气通');
  const nav = page.getByRole('navigation', { name: '工作台导航', exact: true });
  await fillBirthDate(page, '1990-05-12');
  await expect(nav.locator('[aria-current="page"]')).toHaveText('先天对照');
  const count = diagnostics.requests.length;
  await page.getByRole('button', { name: '收起为贴顶刘海' }).click();
  const expand = page.getByRole('button', { name: /^展开运气通/ });
  await expectNotchGeometry(page, 'compact');
  expect(diagnostics.requests, 'Folding does not load a missing birth summary').toHaveLength(count);
  await page.getByRole('button', { name: /^速览运气通/ }).press('Enter');
  await expectNotchGeometry(page, 'preview');
  await expect(page.locator('.yqt-notch')).toContainText('本视图暂无运气摘要');
  expect(diagnostics.requests, 'The preview keeps the birth reference clock asleep').toHaveLength(count);
  const wakeResponsePromise = page.waitForResponse(response => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v1/yunqi/current');
  await expand.press('Enter');
  const wakeResponse = await wakeResponsePromise;
  expect(wakeResponse.status()).toBe(200);
  await expectBirthDate(page, '1990-05-12');
  await settle(page);
  expect(diagnostics.requests.slice(count), 'Only the shared reference clock catches up after waking').toEqual([
    { method: 'GET', url: wakeResponse.url(), body: null },
  ]);
  await nav.getByRole('link', { name: '体质量表', exact: true }).click();
  await expect(page.getByRole('main')).toBeFocused();
  await expect(nav.locator('[aria-current="page"]')).toHaveText('体质量表');
  await expect(page).toHaveTitle('体质量表 · 运气通');
});

test('a folded birth form stays query-free across offline and online, then refreshes its clock once on wake', async ({ page, context, diagnostics }) => {
  await page.clock.install();
  const firstClock = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/current'));
  await page.goto('/yunqi/birth');
  expect((await firstClock).status()).toBe(200);
  await page.getByRole('textbox', { name: '年龄', exact: true }).fill('25');
  await settle(page);
  const count = diagnostics.requests.length;
  await page.getByRole('button', { name: '收起为贴顶刘海' }).click();
  await expectNotchGeometry(page, 'compact');
  await page.clock.fastForward(120_000);
  expect(diagnostics.requests).toHaveLength(count);
  try {
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
    await settle(page);
    expect(diagnostics.requests, 'The actual retained form cannot refetch through its own reconnect observer').toHaveLength(count);
    await page.getByRole('button', { name: /^速览运气通/ }).press('Enter');
    await expectNotchGeometry(page, 'preview');
    expect(diagnostics.requests).toHaveLength(count);
    const wakeResponsePromise = page.waitForResponse(response => response.request().method() === 'GET'
      && new URL(response.url()).pathname === '/api/v1/yunqi/current');
    await page.getByRole('button', { name: /^展开运气通/ }).press('Enter');
    const wakeResponse = await wakeResponsePromise;
    expect(wakeResponse.status()).toBe(200);
    await expect(page.getByRole('textbox', { name: '年龄', exact: true })).toHaveValue('25');
    await settle(page);
    expect(diagnostics.requests.slice(count)).toEqual([
      { method: 'GET', url: wakeResponse.url(), body: null },
    ]);
  } finally {
    await context.setOffline(false);
  }
});

for (const [path, title] of [
  ['/yunqi/year', '年度详情'], ['/yunqi/year/2024', '年度详情'],
  ['/yunqi/year/abc', '年度详情'], ['/yunqi/calculate', '指定时点'],
  ['/yunqi/inquiry', '问诊规划'], ['/not-approved', '页面未找到'],
]) {
  test(`direct drilldown ${path} has a deterministic return`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: '工作台导航', exact: true })).toHaveCount(0);
    const toolbar = page.getByRole('region', { name: '页面导航' });
    if (path === '/yunqi/calculate') {
      await expect(toolbar.getByRole('button', { name: '填入此刻' })).toBeVisible();
      await expect(page.getByRole('main').getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
    } else {
      await expect(toolbar.getByRole('heading', { name: title, exact: true })).toBeVisible();
    }
    await expect(page).toHaveTitle(`${title} · 运气通`);
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await expect(page).toHaveURL(/\/yunqi\/current(?:\?motion=off)?$/);
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page.getByRole('link', { name: '当下运气', exact: true })).toHaveAttribute('aria-current', 'page');
  });
}

test('switching segments resumes the remounted birth input for pointer and keyboard navigation', async ({ page }) => {
  await page.goto('/yunqi/birth');
  const month = page.getByRole('textbox', { name: '月', exact: true });
  const day = page.getByRole('textbox', { name: '日', exact: true });
  const current = page.getByRole('link', { name: '当下运气', exact: true });
  const birth = page.getByRole('link', { name: '先天对照', exact: true });
  await fillBirthDate(page, '1990-03-21');
  await month.focus();
  await current.click();
  await birth.click();
  await settle(page);
  await expect(month).toBeFocused();
  await expect(month).toHaveValue('03');
  await waitForAnimations(page);
  await day.focus();
  await current.press('Enter');
  await expect(current).toHaveAttribute('aria-current', 'page');
  await waitForAnimations(page);
  await birth.press('Enter');
  await settle(page);
  await expect(day).toBeFocused();
  await expect(day).toHaveValue('21');
  // The optional time field is recreated only after the date preview succeeds.
  await page.getByRole('button', { name: /补录时刻/ }).click();
  const time = page.getByLabel('出生时刻', { exact: true });
  await time.fill('09:30');
  await time.focus();
  await current.click();
  await birth.click();
  await expect(time).toBeFocused();
  await expect(time).toHaveValue('09:30');

  // An explicit action in the title bar cancels a still-pending restoration.
  await current.click();
  await expect(month).toHaveCount(0);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const request = page.waitForRequest('**/learning/birth-date-preview');
  await page.route('**/learning/birth-date-preview', async route => {
    await gate;
    await route.continue();
  }, { times: 1 });
  await birth.click();
  await request;
  const theme = page.locator('[data-theme-toggle]');
  try {
    await theme.click();
  } finally {
    release();
  }
  await expect(time).toBeVisible();
  await expect(theme).toBeFocused();
});

test('saving a scrolled visit measures visible summaries and skips folded reading landmarks', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();
  await settle(page);
  const probe = await entry.evaluate(link => {
    const section = link.closest('main').querySelector('.current-all-stages');
    const summary = section.querySelector(':scope > summary');
    const folded = new Set(section.querySelectorAll('h2, h3, h4, summary, blockquote, [role="radio"]'));
    folded.delete(summary);
    let foldedReads = 0, summaryReads = 0;
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (folded.has(this)) foldedReads++;
      if (this === summary) summaryReads++;
      return original.call(this);
    };
    try {
      link.click();
      return { folded: folded.size, closed: !section.open, foldedReads, summaryReads };
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });
  expect(probe.closed).toBe(true);
  expect(probe.folded).toBeGreaterThan(0);
  expect(probe.summaryReads).toBeGreaterThan(0);
  expect(probe.foldedReads).toBe(0);
  await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
});
