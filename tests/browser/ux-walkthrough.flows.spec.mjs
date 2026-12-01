import { test, expect, loadCurrent, settle, screenshot, expectPanelLayout, waitForAnimations } from './fixtures.mjs';
import { expectMoreRows } from './consistency-helpers.mjs';

test('annual year picker opens seven full rows, preserves cancelled choices and commits native keyboard selection', async ({ page, motionMode }) => {
  await page.goto('/yunqi/year/2050');
  const field = page.getByRole('combobox', { name: '分析年份' });
  const value = page.locator('.drilldown-year-selector__value');
  await expect(field).toHaveValue('2050');
  await field.click();
  await expect.poll(() => field.evaluate(node => node.matches(':open'))).toBe(true);
  const metrics = await field.evaluate(node => {
    const picker = getComputedStyle(node, '::picker(select)');
    const fieldBox = node.getBoundingClientRect();
    return {
      width: fieldBox.width, height: fieldBox.height, listWidth: parseFloat(picker.width),
      listHeight: parseFloat(picker.height), rowHeight: node.options[1].getBoundingClientRect().height,
      timing: picker.transitionDuration.split(',')[0].trim(),
    };
  });
  expect(metrics).toMatchObject({ width: 260, height: 38, listWidth: 260, listHeight: 190, rowHeight: 26 });
  expect(metrics.timing).toBe(motionMode === 'full' ? '0.25s' : '0s');
  await expect.poll(() => field.evaluate(node => {
    return Array.from(node.options).filter(option => {
      const row = option.getBoundingClientRect();
      const x = (row.left + row.right) / 2;
      return [row.top + 1, row.bottom - 1].every(y => option.contains(document.elementFromPoint(x, y)));
    }).length;
  })).toBe(7);
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('2050');
  await field.press('Space');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('2100');
  await expect(value).toHaveText('2100');
  await expect(page).toHaveURL(/\/yunqi\/year\/2100/);
  await expect(field).toBeFocused();
  await field.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('1900');
  await field.click();
  await page.keyboard.type('2027');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('2027');
  await expect(value).toHaveText('2027');
  await field.click();
  const next = field.getByRole('option', { name: '2028', exact: true });
  await next.hover();
  await expect(next).not.toHaveCSS('background-color',
    await field.getByRole('option', { name: '2026', exact: true }).evaluate(node => getComputedStyle(node).backgroundColor));
  await next.click();
  await expect(field).toHaveValue('2028');
  await expect(value).toHaveText('2028');
  const closeDuration = await field.evaluate(node => getComputedStyle(node, '::picker(select)').transitionDuration.split(',')[0].trim());
  expect(closeDuration).toBe(motionMode === 'full' ? '0.15s' : '0s');
  await field.click();
  await page.getByRole('heading', { name: '选择运气年' }).click();
  await expect.poll(() => field.evaluate(node => node.matches(':open'))).toBe(false);
  await expect(field).toHaveValue('2028');
});

test('year selection remains usable when the engine rejects a decorative animation', async ({ page, motionMode }) => {
  await page.addInitScript(() => {
    const original = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.closest('.drilldown-year-selector__value')) throw new DOMException('Unsupported effect', 'NotSupportedError');
      return original.apply(this, args);
    };
  });
  await page.goto('/yunqi/year/2024');
  const field = page.getByRole('combobox', { name: '分析年份' });
  await field.selectOption('2025');
  await expect(field).toHaveValue('2025');
  const label = page.locator('.drilldown-year-selector__value');
  await expect(label).toHaveText('2025');
  await expect(page).toHaveURL(/\/yunqi\/year\/2025/);
  const timing = await label.evaluate(node => {
    const old = getComputedStyle(node, '::before');
    const next = getComputedStyle(node.firstElementChild);
    return [old.animationDuration, next.animationDelay, next.animationDuration];
  });
  expect(timing).toEqual(motionMode === 'full' ? ['0.1s', '0.12s', '0.1s'] : ['0s', '0s', '0s']);
  await page.getByRole('button', { name: '下一年' }).click();
  await expect(field).toHaveValue('2026');
  await expect(label).toHaveText('2026');
});

test('current-year shortcut and adjacent-year controls retain URL, bounds and history', async ({ page, diagnostics }) => {
  const currentResponse = page.waitForResponse(response => response.url().endsWith('/learning/current'));
  await page.goto('/yunqi/year');
  const { data: current } = await (await currentResponse).json();
  const apiYear = String(current.facts.year);
  await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue(apiYear);
  await expect(page).toHaveURL(new RegExp(`/yunqi/year/${apiYear}(?:\\?motion=off)?$`));
  await expect(page.locator('.drilldown-annual-summary')).toContainText(apiYear);
  await settle(page);
  expect(diagnostics.requests.map(request => new URL(request.url).pathname)).toEqual([
    '/api/v1/yunqi/learning/current', `/api/v1/yunqi/year/${apiYear}`,
  ]);

  await loadCurrent(page);
  await page.getByRole('link', { name: '年度详情', exact: true }).click();
  await expect(page.locator('.drilldown-annual-summary')).toContainText('2024');
  await page.getByRole('combobox', { name: '分析年份' }).selectOption('');
  await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue(apiYear);
  await expect(page.getByRole('button', { name: '上一年', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '下一年', exact: true })).toBeEnabled();
  await settle(page);
  expect(diagnostics.requests.filter(request => request.url.includes('/year/'))).toHaveLength(2);
  expect(diagnostics.requests).toHaveLength(5);

  await page.getByRole('combobox', { name: '分析年份' }).selectOption('2024');
  await expect(page.locator('.drilldown-annual-summary')).toContainText('2024');
  await page.getByRole('radio', { name: '第 3 步 三之气', exact: true }).check();
  await page.getByRole('button', { name: '下一年', exact: true }).click();
  await expect(page).toHaveURL(/\/yunqi\/year\/2025(?:\?motion=off)?$/);
  await expect(page.locator('.drilldown-annual-summary')).toContainText('2025');
  await expect(page.getByRole('radio').first()).toBeChecked();
  await expect(page.getByRole('button', { name: '下一年', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '上一年', exact: true }).click();
  await expect(page).toHaveURL(/\/yunqi\/year\/2024(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '年度详情', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue('2024');
  await page.goBack();
  await expect(page).toHaveURL(/\/yunqi\/year\/2025(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '年度详情', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue('2025');

  await page.getByRole('combobox', { name: '分析年份' }).selectOption('1900');
  await expect(page.locator('.drilldown-annual-summary')).toContainText('1900');
  await expect(page.getByRole('button', { name: '上一年', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: '分析年份' }).selectOption('2100');
  await expect(page.locator('.drilldown-annual-summary')).toContainText('2100');
  await expect(page.getByRole('button', { name: '下一年', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: '分析年份' }).selectOption('');
  await expect(page).toHaveURL(new RegExp(`/yunqi/year/${apiYear}(?:\\?motion=off)?$`));
  await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue(apiYear);
  expect(diagnostics.requests.every(request => !/\/year\/(1899|2101)$/.test(request.url))).toBe(true);
});

test('annual entry keeps the empty selector when the current API is unavailable and allows manual recovery', async ({ page, diagnostics }) => {
  diagnostics.allowHttpFailure('/api/v1/yunqi/learning/current', 503);
  await page.route('**/api/v1/yunqi/learning/current', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.goto('/yunqi/year');
  await expect(page.getByText('请选择要分析的年份', { exact: true })).toBeVisible();
  await settle(page);
  await expect(page).toHaveURL(/\/yunqi\/year(?:\?motion=off)?$/);
  await expect(page.getByRole('combobox', { name: '分析年份' })).toHaveValue('');
  await expect(page.getByRole('button', { name: '上一年', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '下一年', exact: true })).toBeDisabled();
  expect(diagnostics.requests.filter(request => request.url.includes('/year/'))).toHaveLength(0);
  await page.getByRole('combobox', { name: '分析年份' }).selectOption('2024');
  await expect(page.locator('.drilldown-annual-summary')).toContainText('2024');
});

test('panel stage selection keeps six single-column choices above nearby detail and preserves exact times', async ({ page, diagnostics }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 860 });
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/year/2024'));
  await page.goto('/yunqi/year/2024');
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  const thirdStage = data.sixQi.steps[2];
  expect(thirdStage.name).toBe('三之气');
  const third = page.getByRole('radio', { name: '第 3 步 三之气', exact: true });
  await third.check();
  await expect(third).toHaveAccessibleDescription(`开始 ${thirdStage.start.localTime.slice(5, 16).replace('T', ' ')}，结束 ${thirdStage.end.localTime.slice(5, 16).replace('T', ' ')}；精确边界见计算说明与版本`);
  const detail = page.getByRole('region', { name: '已选择：三之气', exact: true });
  await expect(detail).toBeVisible();
  await waitForAnimations(page);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 400]) {
    await page.setViewportSize({ width, height: 860 });
    const rows = await page.locator('.drilldown-stage-selector__option').evaluateAll(options =>
      options.map(option => {
        const textBounds = node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect();
        };
        const name = textBounds(option.querySelector('strong'));
        const [start, end] = [...option.querySelectorAll('time')].map(textBounds);
        const row = option.getBoundingClientRect();
        return {
          label: option.querySelector('strong').textContent,
          lineOffset: end.top - start.top,
          nameGap: start.left - name.right,
          timeGap: end.left - start.right,
          rightInset: Math.min(row.right, document.documentElement.clientWidth) - end.right,
        };
      }),
    );
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      const context = `${width}px ${row.label}`;
      expect(Math.abs(row.lineOffset), `${context} boundaries share a line`).toBeLessThan(1);
      expect(row.nameGap, `${context} label does not overlap its range`).toBeGreaterThan(0);
      expect(row.timeGap, `${context} has room for its range arrow`).toBeGreaterThan(0);
      expect(row.rightInset, `${context} end time fits inside its visible row`).toBeGreaterThan(0);
    }
  }
  const selector = await page.locator('.drilldown-stage-selector__options').boundingBox();
  const detailBox = await detail.boundingBox();
  const choices = await page.locator('.drilldown-stage-selector__option').all();
  expect(choices).toHaveLength(6);
  let previousBottom = selector.y;
  for (const choice of choices) {
    const bounds = await choice.boundingBox();
    expect(bounds.x).toBe(selector.x);
    expect(bounds.width).toBe(selector.width);
    expect(bounds.y).toBeGreaterThanOrEqual(previousBottom);
    previousBottom = bounds.y + bounds.height;
  }
  expect(detailBox.y - (selector.y + selector.height), 'Feedback follows the choices without a large gap').toBeLessThan(32);
  const contentExtent = await detail.evaluate(element => {
    const main = element.closest('main');
    return element.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
  });
  expect(contentExtent, 'Selected details do not require several full-screen scrolls').toBeLessThan(1500);
  const calculation = page.locator('.drilldown-technical');
  await expect(calculation).not.toHaveAttribute('open');
  const calculationSummary = calculation.locator(':scope > summary');
  await calculationSummary.focus();
  await calculationSummary.press('Enter');
  await expect(calculation).toHaveAttribute('open');
  const exactRange = calculation.getByRole('region', { name: '精确时刻', exact: true })
    .locator('.yunqi-time-details > div').filter({ has: page.getByText('三之气', { exact: true }) });
  await expect(exactRange.locator('time')).toHaveCount(2);
  await exactRange.scrollIntoViewIfNeeded();
  for (const [index, boundary] of [thirdStage.start, thirdStage.end].entries()) {
    const time = exactRange.locator('time').nth(index);
    await expect(time).toBeVisible();
    await expect(time).toHaveText(boundary.localTime.replace('T', ' ').replace(/\+08:00$/, ''));
    await expect(time).toHaveAttribute('datetime', boundary.localTime);
  }
  await calculationSummary.press('Space');
  await expect(calculation).not.toHaveAttribute('open');
  await third.press('ArrowRight');
  await expect(page.getByRole('region', { name: '已选择：四之气', exact: true })).toBeVisible();
  await settle(page);
  expect(diagnostics.requests).toHaveLength(1);
  await expectPanelLayout(page);
  await screenshot(page, testInfo, 'panel-stage-comparison');
});

test('panel navigation, skip link and result traceability support keyboard recovery', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 860 });
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/year/2024'));
  await page.goto('/yunqi/year/2024');
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  const calculation = page.locator('.drilldown-technical');
  await expect(calculation).not.toHaveAttribute('open');
  const calculationSummary = calculation.locator(':scope > summary');
  await calculationSummary.focus();
  await expect(calculationSummary).toBeFocused();
  await calculationSummary.press('Enter');
  await expect(calculation).toHaveAttribute('open');
  const trace = calculation.getByRole('region', { name: '追溯信息', exact: true });
  await trace.scrollIntoViewIfNeeded();
  expect(data.ruleVersion).toBe('YQ-MVP-RULES-1.1.0');
  await expect(trace.getByText(data.ruleVersion, { exact: true })).toBeVisible();
  await expect(trace.getByText('YQ-API-CONTRACT-1.5.0', { exact: true })).toBeVisible();
  const back = page.getByRole('button', { name: '返回', exact: true });
  await back.focus();
  await back.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.getByRole('region', { name: '全年\u202f·\u202f2024', exact: true })).toBeInViewport();
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await expect(page).toHaveURL(/\/yunqi\/birth(?:\?motion=off)?$/);
  const birthContent = page.getByRole('form', { name: '出生运气输入' });
  const birthDate = birthContent.getByRole('textbox', { name: '年龄', exact: true });
  await expect(birthDate).toBeFocused();
  await expect(birthDate).toBeVisible();
  await expect(birthDate).toBeEnabled();
  await expect(birthDate).toBeInViewport();
  await expect(birthContent.getByRole('button', { name: '仅按年份对照', exact: true })).toBeInViewport();
  await page.reload();
  await page.locator('.panel-shell__skip-link').focus();
  await expect(page.getByRole('link', { name: '跳至主要内容' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.getByRole('link', { name: '当下运气', exact: true }).click();
  await expectMoreRows(page);
  const moreRows = page.locator('.current-more__row');
  // Reach the rows by keyboard: after the pointer click above, Chromium does not
  // treat programmatic focus as :focus-visible, so the ring would be the UA default.
  await page.keyboard.press('Tab');
  for (const row of await moreRows.all()) {
    await row.focus();
    await expect(row).toBeFocused();
    await expect(row).toHaveCSS('outline-width', '2px');
    await expect(row).toHaveCSS('outline-offset', '2px');
    await expect(row).toHaveCSS('outline-style', 'solid');
    await expect(row).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  }
  const disclosure = page.locator('.current-technical');
  await disclosure.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(disclosure.getByText(/YunQi 当前查询 API\s·\sYQ-API-CONTRACT-1.5.0/)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(disclosure.getByText(/YunQi 当前查询 API\s·\sYQ-API-CONTRACT-1.5.0/)).toBeHidden();
  await screenshot(page, testInfo, 'keyboard-technical-disclosure');
});

test('a reader can switch segments, resume the same passage and drill back to the chosen annual stage', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.route('**/api/v1/yunqi/learning/current', async route => {
    const response = await route.fetch({
      url: new URL('/api/v1/yunqi/learning/calculate', route.request().url()).href,
      method: 'POST', postData: { dateTime: '2024-10-19T09:00:00+08:00' },
    });
    await route.fulfill({ response });
  });
  const current = await loadCurrent(page);
  const step = current.facts.currentStep;
  expect(step.index).toBeGreaterThan(1);
  const relations = page.locator('.current-relations');
  const trigger = relations.locator('summary');
  await trigger.click();
  await waitForAnimations(page);
  const top = () => trigger.evaluate(el => el.getBoundingClientRect().top - el.closest('main').getBoundingClientRect().top);
  await expect(trigger).toBeInViewport();
  // Capture the position at departure, after any remaining scroll frames.
  const leaving = trigger.evaluate(el => new Promise(resolve => {
    document.addEventListener('click', () => resolve(el.getBoundingClientRect().top -
      el.closest('main').getBoundingClientRect().top), { once: true, capture: true });
  }));
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  const before = await leaving;
  await page.getByRole('link', { name: '当下运气', exact: true }).click();
  await expect(relations).toHaveAttribute('open');
  await expect.poll(async () => Math.abs(await top() - before)).toBeLessThanOrEqual(2);

  await page.getByRole('link', { name: '年度详情' }).click();
  await expect(page.getByRole('radio', { name: `第 ${step.index} 步 ${step.name}` })).toBeChecked();
  const choice = page.getByRole('radio', { name: '第 3 步 三之气' });
  await choice.check();
  const enter = page.getByRole('link', { name: /指定时点/ });
  await enter.click();
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(choice).toBeChecked();
  await expect(enter).toBeFocused();
  await enter.click();
  await page.goBack();
  await expect(choice).toBeChecked();
});

test('returning to an in-progress questionnaire accepts exactly one numeric answer without a refocus click', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/constitution');
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.locator('[data-resume-question]')).toBeFocused();
  const progress = page.locator('.constitution-position');
  await page.keyboard.press('2');
  await expect(progress).toHaveAccessibleName(/已答 1 .*当前第 2 题/);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await page.getByRole('link', { name: '体质量表', exact: true }).click();
  await expect(page.locator('[data-resume-question]')).toBeFocused();
  await page.keyboard.press('3');
  await expect(progress).toHaveAccessibleName(/已答 2 .*当前第 3 题/);
  const source = page.locator('.constitution-source > summary');
  await source.click();
  await source.scrollIntoViewIfNeeded();
  await expect(source).toBeFocused();
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await page.getByRole('link', { name: '体质量表', exact: true }).click();
  await expect(source).toBeFocused();
  await expect(source).toBeInViewport();
  await page.keyboard.press('3');
  await expect(progress).toHaveAccessibleName(/已答 2 .*当前第 3 题/);
  await expect(page.locator('.constitution-source')).toHaveAttribute('open');
});

test('rapid segment activations finish on the last chosen page', async ({ page }) => {
  await loadCurrent(page);
  await page.getByRole('navigation', { name: '工作台导航' }).evaluate(nav => {
    const [current, birth, questionnaire] = nav.querySelectorAll('a');
    for (const link of [birth, questionnaire, current, birth, questionnaire]) link.click();
  });
  await expect(page.getByRole('link', { name: '体质量表', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeVisible();
  await waitForAnimations(page);
  await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
});
