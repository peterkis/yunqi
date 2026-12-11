import { test, expect, loadCurrent, settle, screenshot, scanAccessibility, expectNoPersonalDataInUrl, waitForAnimations } from './fixtures.mjs';
import { expectBirthComparison, expandBirthInput, fillBirthDate, expectBirthDate } from './birth-helpers.mjs';
import { answerConstitution, expectConstitutionResults, confirmConstitutionDestruction, changeConstitutionSex } from './constitution-helpers.mjs';
import { expectClassicsAlignment, expectRelationSources, expectTextLink } from './consistency-helpers.mjs';
import { expectCurrentStageFacts, expectMovementRelation, expectStageDividerAlignment, expectStageHeadingAlignment, expectStageNode } from './stage-facts-helpers.mjs';
import { expectClassicsCards, expectTextContrast } from './visual-assertions.mjs';

async function checkAccessibility(page, testInfo) {
  const scan = await scanAccessibility(page);
  await testInfo.attach('learning-axe-results', { body: JSON.stringify(scan, null, 2), contentType: 'application/json' });
  expect(scan.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }))).toEqual([]);
}

test('current cards retain real API facts, folded stages and sourced original readings with keyboard navigation', async ({ page, diagnostics }, testInfo) => {
  const data = await loadCurrent(page);
  expect(data.movements).toHaveLength(5);
  const otherStages = page.locator('.current-all-stages');
  await expect(otherStages).not.toHaveAttribute('open');
  await expect(page.locator('.current-stage-row button').first()).toBeHidden();
  const now = page.locator('.current-overview__now');
  await expect(now.getByRole('heading', { name: data.currentMovement.name, exact: true })).toBeVisible();
  await expect(now.getByText('北京时间 UTC+08', { exact: true })).toHaveCount(0);
  await expect(page.locator('.current-year-wheel').getByRole('img')).toHaveAttribute('aria-label', /年轮：外环六步气，当前.*；内环五步运，当前/);
  await expect(page.locator('.current-sixqi-progress')).toHaveCount(0);
  await expectCurrentStageFacts(page, data);
  const movement = now.getByRole('region', { name: '当步运' });
  await expect(movement.locator('.ds-relation')).toHaveCount(1);
  await expect(movement).not.toContainText('关系未提供');
  await expect(movement).not.toContainText('主运与客运并列展示。');
  const sourceDetails = page.locator('.current-relations');
  await expect(sourceDetails.locator('summary')).toHaveAccessibleName('这些关系怎么读？');
  await sourceDetails.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(sourceDetails.locator('.relation-reading-summary__chevron')).not.toHaveCSS('transform', 'none');
  await expect(sourceDetails.getByText(data.currentQi.explanation, { exact: true })).toBeVisible();
  await expect(sourceDetails.getByText(data.annualRelation.explanation, { exact: true })).toBeVisible();
  const insights = sourceDetails.locator('.current-relation-reading');
  await expect(insights).toHaveCount(2);
  await expect(insights.locator('.current-relation-reading__scope')).toHaveText(['全年', data.facts.currentStep.name]);
  const summaryChips = [page.locator('.current-overview__annual .ds-relation__chip'), now.getByRole('region', { name: '当步气', exact: true }).locator('.ds-relation__chip')];
  for (const [i, relation] of [data.annualRelation, data.currentQi].entries()) {
    const chip = insights.nth(i).locator('.ds-relation__chip');
    await expect(chip).toHaveText(relation.label === '相生 · 相得' ? '相得' : relation.label);
    await expect(chip).toHaveCSS('background-color', await summaryChips[i].evaluate(node => getComputedStyle(node).backgroundColor));
  }
  await expect(sourceDetails).not.toContainText(data.currentMovement.explanation);
  await expect(page.locator('.panel-shell__colophon')).toHaveCount(0);
  await screenshot(page, testInfo, 'current-guide-expanded');
  await expect(sourceDetails.getByRole('link')).toHaveCount(0);
  await expect(sourceDetails.locator('.learning-source').first()).toHaveAttribute('title', data.annualRelation.sources[0].title);
  await expectRelationSources(sourceDetails);
  await expect(page.getByRole('contentinfo').locator('.panel-shell__credit')).toHaveText('中医科 × 信息管理部');
  await expect(page.getByRole('contentinfo').getByText('联合研发', { exact: true })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('© 2026-2027');
  await expect(page.locator('.rule-explanation__notes')).toContainText('五步运偏移口径');
  await expect(page.locator('.rule-explanation__notes')).toContainText('交界判断待专家确认');
  await sourceDetails.locator('summary').press('Space');
  await expect(sourceDetails.locator('.relation-reading-summary__chevron')).toHaveCSS('transform', 'none');
  await expect(sourceDetails.locator('.learning-source').first()).toBeHidden();
  await otherStages.locator(':scope > summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.current-stage-row button').first()).toBeVisible();
  const movements = page.getByRole('region', { name: '五运全表' });
  const rail = movements.getByRole('navigation');
  await expect(rail.getByRole('button')).toHaveCount(data.movements.length);
  await expect(movements.getByRole('heading', { level: 3 })).toHaveCount(data.movements.length);
  await expect(movements.getByRole('region')).toHaveCount(1);
  await expect(rail.locator('[aria-current="step"]')).toHaveAccessibleName(new RegExp(data.currentMovement.name));
  for (const step of data.movements) {
    const point = rail.getByRole('button', { name: new RegExp(step.name) });
    const item = page.locator(`[id="${await point.getAttribute('aria-controls')}"]`);
    if (await point.getAttribute('aria-expanded') === 'true') await point.press('Space');
    const current = step.index === data.currentMovement.index;
    await expectStageNode(point, current, false);
    await expectStageHeadingAlignment(item);
    await point.press('Enter');
    const detail = movements.getByRole('region', { name: `${step.name}详情` });
    await expectStageNode(point, current, true);
    await point.press('Space');
    await expect(detail).toBeHidden();
    await expectStageNode(point, current, false);
    await point.click();
    await expectMovementRelation(detail, step);
    await expectStageDividerAlignment(detail);
    await expect(movements.locator('footer').getByText(step.explanation, { exact: true })).toBeVisible();
    await expect(movements.getByText(step.explanation, { exact: true })).toHaveCount(1);
    await expectStageHeadingAlignment(item);
    await expect(movements).not.toContainText(step.boundaryMethod);
    await expect(detail.locator('dd')).toHaveText([step.host, step.guest].map(value => `${value.element}运${value.state}（${value.tone}）`));
    await expect(item.locator('time')).toHaveText([step.start, step.end].map(value => value.localTime.slice(5, 16).replace('T', ' ')));
  }
  await expect(movements.getByRole('region')).toHaveCount(data.movements.length);
  await movements.getByRole('button', { name: '收起初运详情' }).press('Space');
  await expect(rail.getByRole('button', { name: /初运/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(movements.getByRole('region')).toHaveCount(data.movements.length - 1);
  await otherStages.locator(':scope > summary').press('Space');
  await expect(page.locator('.current-stage-row button').first()).toBeHidden();
  await expect(page.getByText('文献线索，非个体发病预测', { exact: true })).toHaveCount(0);
  await settle(page);
  expect(diagnostics.requests.filter((request) => request.url.endsWith('/learning/current'))).toHaveLength(1);
  await checkAccessibility(page, testInfo);
  await screenshot(page, testInfo, 'current-focused-learning');

  // Activate the card's stretched area, outside the link text; SPA navigation
  // must preserve this document and must not issue a document request.
  await expectTextLink(page, page.getByRole('link', { name: '原文与释义', exact: true }));
  await page.evaluate(() => { window.c3NavigationSentinel = 'same-document'; });
  await page.locator('.current-overview__quote').scrollIntoViewIfNeeded();
  await waitForAnimations(page);
  const cardBody = await page.locator('.current-overview__quote .ds-info-card__content').boundingBox();
  expect(cardBody).not.toBeNull();
  await page.mouse.click(cardBody.x + cardBody.width / 2, cardBody.y + cardBody.height / 2);
  await expect(page).toHaveURL(/\/yunqi\/current\/classics(?:\?motion=off)?$/);
  expect(await page.evaluate(() => window.c3NavigationSentinel)).toBe('same-document');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.getByRole('button', { name: '当下阶段', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '当下阶段', exact: true })).toHaveCSS('height', '30px');
  await expect(page.getByRole('region', { name: '当下阶段原文', exact: true }).getByText('正在此段', { exact: true })).toBeVisible();
  await expect(page.getByText('原 文', { exact: true })).toBeVisible();
  await expect(page.getByText('释 义', { exact: true })).toBeVisible();
  await expect(page.locator('.classics-card--current')).toHaveCount(data.currentPassages.length);
  await expectClassicsCards(page, testInfo);
  await expectClassicsAlignment(page);
  const notice = page.getByText('原文为文献线索，非个体发病预测', { exact: true });
  await expect(notice).toBeInViewport({ ratio: 1 });
  const firstPassage = data.currentPassages[0];
  const currentSource = page.locator('.classics-card__source .learning-source').first();
  await expect(currentSource).toHaveText(`《${firstPassage.work}·${firstPassage.chapter}》${firstPassage.section}（摘录）`);
  const annualScope = page.getByRole('button', { name: '全年', exact: true });
  await annualScope.focus();
  await page.keyboard.press('Enter');
  await expect(annualScope).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: '全年原文', exact: true }).getByText('正在此段', { exact: true })).toHaveCount(0);
  const cards = page.locator('.current-classics__readings > .classics-card');
  await expect(cards).toHaveCount(data.annualPassages.length);
  await expect(cards.locator('.classics-card__badge')).toHaveText(data.annualPassages.map(() => '全年适用'));
  await expect(page.locator('.classics-card--current')).toHaveCount(0);
  await expectClassicsCards(page, testInfo);
  await expectClassicsAlignment(page);
  for (let index = 0; index < data.annualPassages.length; index += 1) {
    const passage = data.annualPassages[index];
    const card = cards.nth(index);
    await expect(card.locator('.classics-card__source .learning-source')).toHaveText(`《${passage.work}·${passage.chapter}》${passage.section}（摘录）`);
    await expect(card.getByText(passage.explanation, { exact: true })).toBeVisible();
    const full = card.locator('details');
    if (passage.quote.length > 90) {
      await full.locator('summary').focus();
      await page.keyboard.press('Space');
      await expect(full.locator('blockquote p')).toHaveText(passage.quote);
      await expect(full.locator('blockquote')).toBeVisible();
      await full.locator('blockquote').scrollIntoViewIfNeeded();
      await expect(notice).toBeInViewport({ ratio: 1 });
      await full.locator('summary').press('Enter');
      await expect(full.locator('blockquote')).toBeHidden();
    } else {
      await expect(card.locator('blockquote p')).toHaveText(passage.quote);
    }
  }
  await expect(notice).toHaveCount(1);
  await expect(notice).toBeInViewport();
  const readings = page.getByRole('region', { name: '全年原文', exact: true });
  for (const end of ['bottom', 'top']) {
    await readings.evaluate((region, end) => { region.scrollTop = end === 'bottom' ? region.scrollHeight : 0; }, end);
    await expect(notice).toBeInViewport({ ratio: 1 });
  }
  await settle(page);
  expect(diagnostics.requests.filter((request) => request.url.endsWith('/learning/current'))).toHaveLength(2);
  await checkAccessibility(page, testInfo);
  await screenshot(page, testInfo, 'current-classics-annual');
  // A direct reload has no prior browser history requirement for returning.
  await expect(page).toHaveURL(/\/yunqi\/current\/classics(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '原文与释义', exact: true })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/yunqi\/current\/classics(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '原文与释义', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: '原文范围' })).toBeVisible();
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(page.getByRole('region', { name: '全年\u202f·\u202f2024' })).toBeVisible();
});

test('birth comparison submits only requested precision, displays both contexts and clears edited personal data', async ({ page, diagnostics, motionMode }, testInfo) => {
  await page.goto('/yunqi/birth');
  await expect(page.getByRole('form', { name: '出生运气输入' })).toBeVisible();
  await settle(page);
  expect(diagnostics.requests.map(item => new URL(item.url).pathname)).toEqual(['/api/v1/yunqi/current']);
  await expect(page.getByRole('button', { name: '仅按年份对照' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: '年龄' })).toBeFocused();
  await fillBirthDate(page, '1990-05-12');
  const responsePromise = page.waitForResponse((response) => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照' }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  expect(data.birthPrecision).toBe('date');
  expect(JSON.parse(diagnostics.requests.find(item => item.url.endsWith('/learning/birth-comparison')).body)).toEqual({ birthDate: '1990-05-12' });
  const result = page.getByRole('region', { name: '出生与当前运气对照结果' });
  const viewport = page.viewportSize();
  await page.setViewportSize({ ...viewport, width: 320 });
  await expectBirthComparison(page, data);
  await page.setViewportSize(viewport);
  const guide = result.getByRole('button', { name: '这些关系怎么读？' }).first();
  const birthRelations = result.locator('.birth-relation-details').first();
  await guide.hover();
  await page.mouse.down();
  await expect(guide).toHaveCSS('background-color', await guide.evaluate(button => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--accent-subtle)';
    button.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }));
  await page.mouse.up();
  await expect(guide).toHaveAttribute('aria-expanded', 'true');
  await guide.press('Space');
  await expect(guide).toHaveAttribute('aria-expanded', 'false');
  await guide.press('Enter');
  await expect(guide).toHaveAttribute('aria-expanded', 'true');
  await expect(guide.locator('.relation-reading-summary__chevron')).not.toHaveCSS('transform', 'none');
  const matrix = birthRelations.getByRole('table', { name: '五维生克总览' });
  await expect(matrix.getByRole('rowheader')).toHaveText(['岁运', '司天', '在泉', '所处气', '所处运']);
  const relations = data.candidates[0].comparisons;
  const counts = ['相克', '相生', '同五行'].map((group, index) => {
    const matches = relations.filter(({ label }) => index === 0 ? ['出生克当前', '当前克出生'].includes(label)
      : index === 1 ? ['出生生当前', '当前生出生'].includes(label) : label === group);
    return matches.length ? `${matches.length}项${group}` : null;
  }).filter(Boolean);
  await expect(birthRelations.locator('.birth-matrix__counts > span')).toHaveText(counts);
  await expect(birthRelations.getByText(relations[0].explanation, { exact: true })).toHaveCount(1);
  await expect(birthRelations.getByRole('link')).toHaveCount(0);
  await expect(birthRelations.locator('.learning-source')).toHaveCount(1);
  await expectRelationSources(birthRelations);
  await checkAccessibility(page, testInfo);
  await screenshot(page, testInfo, 'birth-relations-expanded');
  await guide.press('Space');
  await expect(guide).toHaveAttribute('aria-expanded', 'false');
  await expect(birthRelations).toBeHidden();
  await expect(guide.locator('.relation-reading-summary__chevron')).toHaveCSS('transform', 'none');
  await checkAccessibility(page, testInfo);
  await screenshot(page, testInfo, 'birth-and-current-comparison');
  await expandBirthInput(page);
  await fillBirthDate(page, '1990-03-21');
  await page.getByRole('button', { name: /补录时刻/, exact: true }).click();
  await expect(result).toHaveCount(0);
  await page.getByLabel('出生时刻', { exact: true }).fill('09:30:21');
  const exactResponsePromise = page.waitForResponse((response) => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照' }).click();
  const exactResponse = await exactResponsePromise;
  expect(exactResponse.status()).toBe(200);
  const { data: exact } = await exactResponse.json();
  expect(exact.birthPrecision).toBe('time');
  await expectBirthComparison(page, exact);
  expect(JSON.parse(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison')).at(-1).body)).toEqual({ birthDate: '1990-03-21', birthTime: '09:30:21' });
  await page.getByRole('button', { name: '清空本次资料' }).click();
  await page.getByRole('button', { name: '确认清空' }).click();
  await expect(result).toHaveCount(0);
  await expectBirthDate(page, '');
  await expect(page.getByRole('button', { name: /补录时刻/ })).toHaveCount(0);
  expectNoPersonalDataInUrl(page, motionMode);
});

test('constitution workflow keeps its snapshot, prevents partial scoring and preserves all nine results', async ({ page, diagnostics }, testInfo) => {
  await page.goto('/yunqi/constitution');
  const form = page.getByRole('form', { name: '中医体质量表' });
  await expect(form).toBeVisible();
  const context = page.getByRole('complementary', { name: '本次测评对照背景', exact: true });
  await expect(context).toBeVisible();
  await expect(page.locator('.constitution-time-details')).toHaveCount(0);
  const source = page.locator('.constitution-source');
  await source.locator('summary').click();
  await expect(source.locator('p')).toHaveText([/YQ-CONSTITUTION-1\.0\.0$/, /^采用2025版国家标准/]);
  await expect(source.getByText(/^请根据近一年的体验和感觉逐题回答/)).toHaveCount(0);
  await expect(source.locator('.learning-source')).toHaveText('GB/T 46939-2025');
  await source.locator('summary').click();
  await form.evaluate(element => element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await expect(page.getByRole('alert')).toContainText('请先选择量表所用性别');
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.getByRole('radiogroup').getByRole('radio', { checked: true })).toHaveCount(0);
  await form.evaluate(element => element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await expect(page.getByRole('alert')).toContainText('26 题未作答');
  expect(diagnostics.requests.filter(request => request.method === 'POST')).toHaveLength(0);
  await expect(page.locator('.constitution-answer-form .constitution-actions').getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(1);
  await page.keyboard.press('1');
  await expect(page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
  await page.getByRole('button', { name: '结束并销毁', exact: true }).click();
  await confirmConstitutionDestruction(page);
  await expect(page.getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(0);
  const submitted = await answerConstitution(page);
  const scoreResponse = await submitted.response();
  expect(scoreResponse.status()).toBe(200);
  const { data } = await scoreResponse.json();
  const result = await expectConstitutionResults(page, data);
  const body = JSON.parse(diagnostics.requests.find(request => request.url.endsWith('/constitution/assess')).body);
  expect(body.sex).toBe('male');
  expect(body.questionnaireId).toBe('GBT46939-2025');
  expect(Object.keys(body.answers)).toHaveLength(26);
  await result.scrollIntoViewIfNeeded();
  await checkAccessibility(page, testInfo);
  await screenshot(page, testInfo, 'constitution-nine-dimensions');
  await page.getByRole('button', { name: '核对作答' }).click();
  await page.getByRole('button', { name: /^第 4 题.*耐受不了寒冷/ }).click();
  await expect(page.getByRole('radio', { name: /^1 / })).toBeChecked();
  await page.getByRole('radio', { name: /^4 / }).click();
  const rescored = page.waitForRequest(request => request.url().endsWith('/constitution/assess'));
  await page.getByRole('button', { name: '保存并重新计分' }).click();
  const correction = await rescored;
  expect(correction.postDataJSON()).toEqual({ ...body, answers: { ...body.answers, cold_intolerance: 4 } });
  const corrected = await correction.response();
  expect(corrected.status()).toBe(200);
  await expectConstitutionResults(page, (await corrected.json()).data);
  await expect(result.locator('.constitution-result-title')).toBeFocused();
  await page.getByRole('button', { name: '结束并销毁', exact: true }).click();
  await confirmConstitutionDestruction(page);
  await page.getByRole('radio', { name: '女性量表', exact: true }).click();
  await expect(result).toHaveCount(0);
  await expect(page.getByRole('img', { name: /已答 0 \/ 26/ })).toBeVisible();
  await expect(page.getByRole('radiogroup').getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.locator('.constitution-answer-form .constitution-actions').getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(1);
  await page.keyboard.press('1');
  await expect(page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
  await page.getByRole('button', { name: '结束并销毁', exact: true }).click();
  await confirmConstitutionDestruction(page);
  await expect(page.getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: '女性量表', exact: true })).not.toBeChecked();
  await expect(page.locator('.constitution-question-screen')).toHaveCount(0);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/current'))).toHaveLength(1);
});

test('constitution gender confirmation fallback handles Escape from both the trigger and the popover', async ({ page }) => {
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => args[0] === 'top: anchor(bottom)' ? false : supports(...args);
  });
  await page.goto('/yunqi/constitution');
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.locator('.constitution-question-title')).toBeFocused();
  await page.keyboard.press('3');
  const progress = page.getByRole('img', { name: /已答 1 \/ 26.*第 2 题/ });
  await expect(progress).toBeVisible();
  const change = page.getByRole('button', { name: '更换', exact: true });
  const confirmation = page.getByRole('alertdialog', { name: '更换将清空已作答的 1 题', exact: true });
  for (const focus of ['trigger', 'cancel']) {
    await change.press('Enter');
    await expect(confirmation).toBeVisible();
    await expect(confirmation).not.toHaveAttribute('popover');
    await expect(confirmation.getByRole('button', { name: '取消', exact: true })).toBeFocused();
    if (focus === 'trigger') {
      await page.keyboard.press('Shift+Tab');
      await expect(change).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);
    await expect(change).toHaveAttribute('aria-expanded', 'false');
    await expect(change).toBeFocused();
    await expect(progress).toBeVisible();
  }
});

for (const theme of ['light', 'dark']) {
  test(`constitution gender change: ${theme} anchored confirmation, outside interaction, Escape and empty answers`, async ({ page, diagnostics }, testInfo) => {
    await page.goto('/yunqi/constitution');
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
    const gender = page.getByRole('radiogroup', { name: '量表所用性别', exact: true });
    await expect(gender).toBeVisible();
    await expect(page.locator('input[type="date"], input[type="radio"]')).toHaveCount(0);
    await checkAccessibility(page, testInfo);
    await gender.getByRole('radio', { name: '男性量表', exact: true }).click();
    await expect(gender).toHaveCount(0);
    const edition = page.locator('.constitution-edition-badge');
    await expect(edition).toHaveText('男性版');
    await waitForAnimations(page);
    await expectTextContrast(edition);
    const maleTint = await edition.evaluate(element => getComputedStyle(element).backgroundColor);
    const context = page.getByRole('complementary', { name: '本次测评对照背景' });
    const link = context.getByRole('link', { name: '未填写 · 去对照 ›' });
    const [left, cell, target, empty, action] = await Promise.all([
      context.locator('dd').first(), context.locator('dd').last(), link, link.locator('span').first(), link.locator('span').last(),
    ].map(item => item.boundingBox()));
    expect(Math.abs((empty.y + empty.height / 2) - (left.y + left.height / 2))).toBeLessThanOrEqual(1);
    expect(empty.y).toBeCloseTo(action.y, 0);
    expect(action.x + action.width).toBeCloseTo(cell.x + cell.width, 0);
    expect(target.height).toBeGreaterThanOrEqual(32);
    await changeConstitutionSex(page, '女', 0);
    await expect(page.getByRole('button', { name: '确认', exact: true })).toHaveCount(0);
    await expect(edition).toHaveText('女性版');
    await expectTextContrast(edition);
    await expect(edition).not.toHaveCSS('background-color', maleTint);
    await page.keyboard.press('3');
    await expect(page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
    const change = page.getByRole('button', { name: '更换', exact: true });
    const confirmation = page.getByRole('alertdialog', { name: '更换将清空已作答的 1 题', exact: true });
    const question = page.locator('.constitution-question-header:visible');
    const hudNode = page.locator('.constitution-sex-confirmation').filter({ has: page.getByText('更换将清空已作答的 1 题', { exact: true }) });
    await hudNode.evaluate(node => {
      node.addEventListener('transitionrun', event => {
        if (event.target === node && event.propertyName === 'transform') node.dataset.testSawExpansion = 'yes';
      }, { passive: true });
    });
    for (const method of ['button', 'Escape', 'outside']) {
      // Measure the resting question, after its page entrance and prior action.
      await waitForAnimations(page);
      const before = await question.boundingBox();
      const trigger = await change.boundingBox();
      const badge = await edition.boundingBox();
      expect(trigger.x - badge.x - badge.width).toBeGreaterThanOrEqual(0);
      expect(trigger.x - badge.x - badge.width).toBeLessThanOrEqual(8);
      await change.click();
      await expect(confirmation).toBeVisible();
      await expect(confirmation).toHaveAttribute('popover', 'auto');
      expect(await confirmation.evaluate(node => node.matches(':popover-open'))).toBe(true);
      await expect(page.getByRole('button', { name: '取消', exact: true })).toBeFocused();
      await waitForAnimations(page);
      if (testInfo.project.use.motionMode === 'full') await expect(confirmation).toHaveAttribute('data-test-saw-expansion', 'yes');
      else await expect(confirmation).not.toHaveAttribute('data-test-saw-expansion', 'yes');
      await expect(confirmation).toHaveCSS('background-color', theme === 'light' ? 'rgb(30, 51, 43)' : 'rgb(39, 64, 54)');
      await expect(confirmation).toHaveCSS('border-radius', '999px');
      await expect(confirmation.getByRole('button', { name: '确认', exact: true })).toHaveCSS('background-color', 'rgb(184, 76, 43)');
      expect(await question.boundingBox()).toEqual(before);
      expect(await change.boundingBox()).toEqual(trigger);
      const hud = await confirmation.boundingBox();
      expect(hud.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
      expect(hud.y - trigger.y - trigger.height).toBeLessThan(20);
      expect(trigger.x).toBeGreaterThanOrEqual(hud.x);
      expect(trigger.x).toBeLessThan(hud.x + hud.width);
      await checkAccessibility(page, testInfo);
      await screenshot(page, testInfo, `constitution-gender-confirmation-${theme}-${method}`);
      if (method === 'button') await page.getByRole('button', { name: '取消', exact: true }).click();
      else if (method === 'outside') await question.click();
      else await page.keyboard.press('Escape');
      await expect(confirmation).toHaveCount(0);
      if (method !== 'outside') await expect(change).toBeFocused();
      await expect(page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
      await expect(page.getByRole('img', { name: /已答 1 \/ 26/ })).toBeVisible();
    }
    await change.click();
    await expect(confirmation).toBeVisible();
    await change.click();
    await expect(confirmation).toHaveCount(0);
    await change.click();
    const option = page.getByRole('radio', { name: '4 经常（相当）', exact: true });
    await option.click();
    await expect(confirmation).toHaveCount(0);
    await expect(page.getByRole('img', { name: /已答 2 \/ 26/ })).toBeVisible();
    await expect(page.locator('.constitution-position:visible')).toHaveAttribute('aria-label', /当前第 3 题/);
    await page.getByRole('button', { name: '上一题', exact: true }).click();
    await expect(option).toBeChecked();
    await page.getByRole('button', { name: '上一题', exact: true }).click();
    await expect(page.getByRole('radio', { name: '3 有时（有些）', exact: true })).toBeChecked();
    await change.click();
    await page.getByRole('button', { name: '确认', exact: true }).click();
    await expect(gender.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
    await expect(page.locator('.constitution-question-screen')).toHaveCount(0);
    await gender.getByRole('radio', { name: '男性量表', exact: true }).click();
    await expect(page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 1 题/);
    await expect(page.getByRole('img', { name: /已答 0 \/ 26/ })).toBeVisible();
    expect(diagnostics.requests.filter(request => request.url.endsWith('/constitution/assess'))).toHaveLength(0);
  });
}
