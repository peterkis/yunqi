import { test, expect, screenshot, expectTypeScale, scanAccessibility, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';
import { answerConstitution, constitutionResultValues, expectConstitutionAnswerLayout, expectConstitutionResults, expectConstitutionResultLayout, expectConstitutionDisclosures, expectConstitutionSegments, expectConstitutionMixedReference, confirmConstitutionDestruction, expectSnapshotInkAlignment } from './constitution-helpers.mjs';
import { expectViewControls, samplePixels } from './visual-assertions.mjs';

// Fixed answer vectors for the versioned male questionnaire, sent through the
// real Service. Each run verifies its returned count; these are UI regressions,
// not expert scoring cases or independent clinical samples.
const profiles = [
  { count: 1, title: '痰湿质', values: constitutionResultValues },
  { count: 2, title: '偏颇质兼夹', values: [1, 3, 2, 4, 4, 4, 3, 5, 2, 1, 4, 3, 2, 2, 1, 3, 3, 2, 2, 2, 4, 1, 4, 2, 2, 2] },
  { count: 6, title: '偏颇质兼夹', values: [4, 4, 2, 4, 4, 5, 4, 5, 4, 4, 4, 3, 3, 4, 2, 3, 3, 3, 4, 4, 2, 3, 2, 2, 2, 2] },
  { count: 7, title: '偏颇质兼夹', values: [1, 2, 2, 3, 5, 4, 3, 2, 5, 5, 4, 2, 3, 5, 3, 1, 5, 3, 3, 4, 1, 4, 5, 4, 4, 3] },
];

async function measureDestroyCapsuleWidth(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    // CSSOM rounds transform matrix components. Use the renderer's transformed
    // pseudo-element quad for the exact peak-width limit.
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId, selector: '.constitution-actions[data-confirming]',
    });
    const { node } = await cdp.send('DOM.describeNode', { nodeId });
    const face = node.pseudoElements.find(pseudo => pseudo.pseudoType === 'before');
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: face.backendNodeId });
    const xs = model.border.filter((_, index) => index % 2 === 0);
    return Math.max(...xs) - Math.min(...xs);
  } finally {
    await cdp.detach();
  }
}

async function openDestroyCapsule(bar, trigger, button, row, testInfo) {
  const page = bar.page();
  const level = await bar.evaluate(element => element.closest('[data-motion]').dataset.motion);
  if (level !== 'full') {
    await trigger.click();
    await expect(bar).not.toHaveAttribute('data-destroy-fluid');
    await expect(bar).not.toHaveAttribute('data-destroy-moving');
    expect(await bar.evaluate(element => getComputedStyle(element, '::before').transform)).toBe('none');
    return;
  }

  const cancel = bar.getByRole('button', { name: '取消', exact: true });
  const read = () => bar.evaluate(element => {
    const paintedFace = host => {
      const style = getComputedStyle(host, '::before');
      const width = Number.parseFloat(style.width);
      const height = Number.parseFloat(style.height);
      const [originX, originY] = style.transformOrigin.split(' ').map(Number.parseFloat);
      const transform = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
      // Pseudo-elements lack a DOM rect. Project their corners about the
      // computed transform origin to measure the surface at this frame.
      const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) =>
        transform.transformPoint(new DOMPoint(x - originX, y - originY)));
      const xs = corners.map(point => point.x);
      const ys = corners.map(point => point.y);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        right: Number.parseFloat(style.right) + width - (originX + Math.max(...xs)),
      };
    };
    const pill = paintedFace(element);
    const core = element.querySelector('[data-confirm-destroy]');
    const confirm = element.querySelector('.constitution-actions__state--confirm');
    const coreFace = paintedFace(core);
    const { x, y, width, height } = element.getBoundingClientRect();
    const host = element.parentElement;
    const fixed = host.matches('.panel-shell__actions') ? {
      mainBottom: host.previousElementSibling.getBoundingClientRect().bottom,
      footerTop: host.nextElementSibling.getBoundingClientRect().top,
    } : undefined;
    return {
      row: { x, y, width, height }, fixed,
      ...pill, coreWidth: coreFace.width, coreRight: coreFace.right,
      triggerOpacity: Number(getComputedStyle(element.querySelector('.constitution-actions__trigger-label')).opacity),
      confirmOpacity: Number(getComputedStyle(core.firstElementChild).opacity),
      promptOpacity: Number(getComputedStyle(confirm.firstElementChild).opacity),
      cancelOpacity: Number(getComputedStyle(confirm.querySelector('.ds-button--text')).opacity),
      pointer: getComputedStyle(core).pointerEvents,
    };
  });

  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 200));
  try {
    await trigger.press('Enter');
    await expect(cancel).toBeFocused();
    await expect(bar.getByRole('button')).toHaveText(['取消', '确认销毁']);
    const origin = await read();
    expect(origin.width).toBeCloseTo(button.width, 0);
    expect(origin.height).toBeCloseTo(button.height, 0);
    expect(origin.coreWidth).toBeCloseTo(button.width, 0);
    expect(origin).toMatchObject({ triggerOpacity: 1, confirmOpacity: 0, pointer: 'none' });
    // Allow one frame of phase offset between the click and the clock's first rAF.
    await page.clock.runFor(80);
    const opening = await read();
    expect(opening.width).toBeGreaterThan(origin.width);
    expect(opening.width).toBeLessThan(row.width);
    expect(opening.coreWidth).toBeLessThan(origin.coreWidth);
    expect(opening.promptOpacity).toBeGreaterThan(opening.cancelOpacity);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    const reversed = await read();
    expect(reversed.width).toBe(opening.width);
    await page.clock.runFor(16);
    const momentum = await read();
    expect(momentum.width, 'The pill retains its outward momentum on reversal').toBeGreaterThan(reversed.width);
    await page.clock.runFor(640);
    await expect(bar).not.toHaveAttribute('data-destroy-moving');
    expect((await read()).width).toBeCloseTo(button.width, 0);

    await trigger.press('Enter');
    await page.clock.runFor(176);
    const peak = { ...await read(), width: await measureDestroyCapsuleWidth(page) };
    expect(peak.width).toBeGreaterThan(row.width + 5);
    expect(peak.width).toBeLessThanOrEqual(row.width + 16);
    expect(peak).toMatchObject({ height: row.height, confirmOpacity: 1, promptOpacity: 1, cancelOpacity: 1, pointer: 'auto' });
    await page.clock.runFor(480);
    await expect(bar).not.toHaveAttribute('data-destroy-moving');
    const rest = await read();
    expect(rest.width).toBeCloseTo(row.width, 0);
    expect(rest.coreRight).toBe(0);
    for (const frame of [origin, opening, reversed, momentum, peak, rest]) {
      expect(frame.right).toBe(0);
      expect(frame.row).toEqual(row);
      expect(frame.fixed).toEqual(origin.fixed);
    }
    await testInfo.attach('destroy-capsule-frames', {
      body: JSON.stringify({ origin, opening, reversed, momentum, peak, rest }), contentType: 'application/json',
    });
  } finally {
    await page.clock.resume();
  }
}

async function expectDecisionDetails(result, testInfo) {
  const decision = result.getByRole('region', { name: '量表判定', exact: true });
  const page = result.page();
  await decision.scrollIntoViewIfNeeded();
  const card = await decision.boundingBox();
  const edgePng = await page.screenshot({ scale: 'css', clip: {
    x: Math.round(card.x), y: Math.round(card.y + card.height / 2), width: 3, height: 1,
  } });
  const [edge, beside] = await samplePixels(page, edgePng, [[0, 0], [1, 0]]);
  const difference = Math.max(...edge.map((channel, index) => Math.abs(channel - beside[index])));
  expect(difference, 'The warm wash reaches the left edge continuously').toBeLessThanOrEqual(5);

  const readTopLayout = () => decision.locator(':scope > header, :scope > .constitution-matched-types').evaluateAll(elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      const parent = element.parentElement.getBoundingClientRect();
      return [box.left - parent.left, box.top - parent.top, box.width, box.height].map(Math.round);
    }));
  const closedLayout = await readTopLayout();
  const toggle = decision.getByRole('button', { name: '判定标准' });
  await toggle.click();
  const standards = decision.locator('.constitution-standards');
  await expect(standards).toBeVisible();
  await waitForAnimations(page);
  expect(await readTopLayout()).toEqual(closedLayout);
  const gap = await standards.evaluate(element => {
    const chips = element.closest('.constitution-decision').querySelectorAll('.constitution-match-chip');
    return element.getBoundingClientRect().top - chips[chips.length - 1].getBoundingClientRect().bottom;
  });
  await testInfo.attach('decision-edge-and-spacing', { body: JSON.stringify({ edge, beside, gap }), contentType: 'application/json' });
  expect(gap).toBeCloseTo(12, 0);

  const bands = standards.locator('.constitution-standards__bands > div');
  await expect(bands.locator('dt')).toHaveText(['<30', '≥30 且 <40', '≥40']);
  await expect(bands.locator('dd')).toHaveText(['未达标', '倾向是', '判为是']);
  const bandLayout = await bands.evaluateAll(elements => elements.map(element => ({
    width: element.getBoundingClientRect().width,
    thresholdTop: element.querySelector('dt').getBoundingClientRect().top,
    labelTop: element.querySelector('dd').getBoundingClientRect().top,
    color: getComputedStyle(element, '::before').backgroundColor,
  })));
  expect(new Set(bandLayout.map(band => band.color)).size).toBe(3);
  for (const band of bandLayout) {
    expect(Math.abs(band.width - bandLayout[0].width)).toBeLessThanOrEqual(1);
    expect(band.thresholdTop).toBeCloseTo(bandLayout[0].thresholdTop, 0);
    expect(band.labelTop).toBeCloseTo(bandLayout[0].labelTop, 0);
  }
  expect(await standards.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  if (page.viewportSize().width >= 400) {
    const termTops = await standards.locator('.constitution-standards__formula > span').evaluateAll(terms =>
      terms.map(term => term.getBoundingClientRect().top));
    expect(termTops[0]).toBeCloseTo(termTops[1], 0);
  }
  await expectTypeScale(page, testInfo, 'decision-standards');
  await testInfo.attach('decision-standards', { body: await standards.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  await toggle.click();
  await expect(standards).toBeHidden();
}

test('five scored matches highlight both leaders and show the two Dahan candidates in separate lines', async ({ page }, testInfo) => {
  await page.goto('/yunqi/birth');
  await page.getByRole('radio', { name: '按出生年份' }).click();
  await page.getByRole('textbox', { name: '年', exact: true }).fill('1987');
  await page.getByRole('button', { name: '仅按年份对照' }).click();
  await page.getByRole('button', { name: '开始体质测评' }).click();
  const values = [4, 4, 3, 3, 4, 4, 3, 4, 1, 2, 2, 4, 4, 4, 3, 3, 3, 2, 2, 2, 4, 4, 2, 2, 2, 2];
  const request = await answerConstitution(page, page, { values });
  const { data } = await (await request.response()).json();
  const result = await expectConstitutionResults(page, data);
  await expect(result.locator('.constitution-match-count')).toHaveText('5 项达标');
  await expect(result.locator('[data-leading="true"] .constitution-match-chip')).toHaveText(['气虚质 75', '痰湿质 75']);
  await expect(result.locator('[data-leading="false"] .constitution-match-chip')).toHaveText(['气郁质 67', '阳虚质 58', '湿热质 50']);
  const reference = result.locator('.constitution-reference-rows');
  await expect(reference.locator('.constitution-dahan-badge')).toHaveText('大寒交界');
  await expect(reference.locator('.constitution-candidate-prefix')).toHaveText(['交节前', '交节起']);
  await expect(reference.locator('.constitution-context-candidate .ds-element')).toHaveText(['丙寅 · 水运太过', '丁卯 · 木运不及']);
  const standards = result.getByRole('button', { name: '判定标准' });
  await standards.press('Enter');
  await expect(result.locator('.constitution-standards')).toBeVisible();
  await standards.press('Space');
  await expect(result.locator('.constitution-standards')).toBeHidden();
  for (const width of [400, 320]) {
    await page.setViewportSize({ width, height: 640 });
    if (width === 320) await page.getByRole('button', { name: '切换至深色主题' }).click();
    await expectConstitutionResultLayout(result, testInfo);
    const lines = await reference.locator('.constitution-context-candidate').evaluateAll(items => items.map(item => {
      const prefix = item.firstElementChild.getBoundingClientRect();
      const value = item.lastElementChild.getBoundingClientRect();
      return { top: prefix.top, bottom: prefix.bottom, valueTop: value.top, overflow: item.scrollWidth - item.clientWidth };
    }));
    expect(lines[0].bottom).toBeLessThanOrEqual(lines[1].top);
    for (const line of lines) {
      expect(Math.abs(line.top - line.valueTop)).toBeLessThanOrEqual(3);
      expect(line.overflow).toBeLessThanOrEqual(1);
    }
    const snapshots = result.getByText('本次对照快照与候选区间', { exact: true });
    await snapshots.click();
    const shadowMargin = await snapshots.evaluate(summary => {
      const content = getComputedStyle(summary.closest('details'), '::details-content');
      return content.overflowX === 'clip' ? parseFloat(content.overflowClipMargin) : null;
    });
    if (shadowMargin !== null) expect(shadowMargin).toBeGreaterThanOrEqual(16);
    const intervals = result.locator('.constitution-birth-candidate footer');
    await expect(intervals).toHaveCount(2);
    const footers = await intervals.all();
    const [before, after] = await Promise.all(footers.map(footer => footer.locator('time').allTextContents()));
    expect(before[0]).toBe('1987-01-01 00:00');
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe('1988-01-01 00:00');
    for (const footer of footers) {
      await expect(footer.getByText('可能区间', { exact: true })).toBeVisible();
      const sameLine = await footer.evaluate(node => {
        const label = node.firstElementChild.getBoundingClientRect();
        const [start, end] = [...node.querySelectorAll('time')].map(time => time.getBoundingClientRect());
        return label.right < start.left && label.top < start.bottom && label.bottom > start.top &&
          Math.abs(start.y - end.y) <= 1 && end.right <= node.getBoundingClientRect().right + 1;
      });
      expect(sameLine).toBe(true);
      await expectSnapshotInkAlignment(footer.locator('..'));
    }
    await snapshots.click();
    expect((await scanAccessibility(page)).violations).toEqual([]);
  }
});

test('constitution progress shows answered questions and keeps current dimensions in the grid', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/constitution');
  await page.getByRole('radio', { name: '女性量表', exact: true }).click();
  const heading = page.locator('.constitution-question-title');
  await expect(heading).toHaveText('您精力充沛吗？');
  await page.keyboard.press('1');
  await expect(heading).toHaveText('您容易疲乏吗？');
  await page.keyboard.press('2');
  await expect(heading).toHaveText('您感到闷闷不乐、情绪低沉吗？');
  const progress = page.locator('.constitution-dimensions');
  const disclosure = progress.getByRole('button', { name: '体质维度作答进度' });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await disclosure.click();
  await heading.focus();
  await expect(progress.getByRole('img', { name: '气虚质：1/3', exact: true })).toBeVisible();
  await expect(progress.getByRole('img', { name: '气郁质：0/3，当前题所属维度', exact: true })).toBeVisible();
  await page.keyboard.press('3');
  await expect(heading).toContainText('您比一般人耐受不了寒冷');
  await expect(progress.getByRole('img', { name: '平和质：3/4，当前题所属维度', exact: true })).toBeVisible();
  await expect(progress.getByRole('img', { name: '气郁质：1/3', exact: true })).toBeVisible();
  await expect(progress.getByRole('img', { name: '阳虚质：0/3，当前题所属维度', exact: true })).toBeVisible();
  await expect(progress.locator('.constitution-position')).toHaveText('已答 3 / 26');
  await expect(progress.locator('.constitution-progress-note')).toHaveCount(0);
  await expect(progress.locator('.constitution-position')).toHaveAccessibleName('已答 3 / 26 题，当前第 4 题');
  await page.getByRole('button', { name: '上一题', exact: true }).click();
  await expect(progress.locator('.constitution-position')).toHaveAccessibleName('已答 3 / 26 题，当前第 3 题');
  await expect(progress.locator('.constitution-position')).toHaveText('已答 3 / 26');
  await expect(progress.getByRole('img', { name: '阳虚质：0/3', exact: true })).toBeVisible();
});

for (const [width, theme] of [[400, 'light'], [320, 'dark']]) {
  test(`constitution destroy confirmation stays in its 44px row at ${width}px in ${theme} mode`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto('/yunqi/constitution');
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await page.getByRole('radio', { name: '男性量表', exact: true }).click();
    const previous = page.getByRole('button', { name: '上一题', exact: true });
    await expect(previous).toBeDisabled();
    await expect(previous).toHaveCSS('opacity', '0.65');
    await page.keyboard.press('2');
    const progress = page.locator('.constitution-position');
    await expect(progress).toHaveAttribute('aria-label', /当前第 2 题/);
    const bar = page.locator('.constitution-answer-form .constitution-actions');
    const trigger = bar.getByRole('button', { name: '结束并销毁', exact: true });
    await expect(bar.getByRole('button')).toHaveText(['上一题', '结束并销毁']);
    await expect(page.locator('.panel-shell__actions')).toHaveCount(0);
    await waitForAnimations(page);
    await trigger.scrollIntoViewIfNeeded();
    const geometry = () => bar.evaluate(el => {
      const form = el.closest('form');
      const box = node => { const { x, y, width, height } = node.getBoundingClientRect(); return { x, y, width, height }; };
      return { bar: box(el), options: box(form.querySelector('[role="radiogroup"]')), notes: box(form.parentElement.querySelector('.constitution-notes')) };
    });
    const before = await geometry();
    expect(before.bar.height).toBe(44);
    const lastButton = await trigger.boundingBox();
    expect(lastButton.x + lastButton.width).toBeCloseTo(before.bar.x + before.bar.width, 0);
    await screenshot(page, testInfo, 'answer-actions');
    await openDestroyCapsule(bar, trigger, lastButton, before.bar, testInfo);
    const cancel = bar.getByRole('button', { name: '取消', exact: true });
    await expect(cancel).toBeFocused();
    expect(await geometry()).toEqual(before);
    const confirm = bar.getByRole('button', { name: '确认销毁', exact: true });
    await expect(confirm).toBeInViewport({ ratio: 1 });
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await screenshot(page, testInfo, 'confirm-destroy');
    await page.keyboard.press('5');
    await expect(progress).toHaveText('已答 1 / 26');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    expect(await geometry()).toEqual(before);
    await trigger.press('Enter');
    await cancel.click();
    await expect(trigger).toBeFocused();
    await trigger.click();
    const source = page.locator('.constitution-source > summary');
    await source.click();
    await expect(cancel).toHaveCount(0);
    await expect(source).toBeFocused();
    await expect(page.locator('.constitution-source')).toHaveAttribute('open', '');
    await expect(progress).toHaveText('已答 1 / 26');
    await trigger.click();
    const option = page.getByRole('radio', { name: '3 有时（有些）', exact: true });
    await option.click();
    await expect(cancel).toHaveCount(0);
    await expect(progress).toHaveAttribute('aria-label', '已答 2 / 26 题，当前第 3 题');
    await bar.getByRole('button', { name: '上一题' }).click();
    await expect(option).toBeChecked();
    await trigger.press('Enter');
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await confirm.press('Enter');
    await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
  });
}

for (const theme of ['light', 'dark']) {
  test(`constitution F4: ${theme} question announcement has no outline and Tab keeps option rings`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/yunqi/constitution');
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
    await page.getByRole('radio', { name: '男性量表', exact: true }).click();
    const heading = page.locator('h3.constitution-question-title');
    await expect(heading).toBeFocused();
    await page.keyboard.press('2');
    await expect(page.locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS('outline-style', 'none');
    await expect(page.locator('.constitution-progress-grid > [data-current="true"] .constitution-dimension-name')).toHaveText(['平和', '气虚']);
    await page.getByRole('button', { name: '上一题', exact: true }).click();
    const selected = page.getByRole('radio', { name: '2 很少（有一点）', exact: true });
    const selectedFace = selected.locator('.ds-scale-option__face');
    await expect(selected).toBeChecked();
    const header = page.locator('.constitution-question-header');
    const shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.42)' : 'rgba(42, 84, 70, 0.42)';
    await expect(header).toHaveCSS('box-shadow', `${shadowColor} 0px 8px 22px -8px`);
    await expect(selectedFace).toHaveCSS('background-color', await header.evaluate(element => getComputedStyle(element).backgroundColor));
    await expect(selectedFace).toHaveCSS('color', await header.evaluate(element => getComputedStyle(element).color));
    await page.keyboard.press('Tab');
    await expect(selected).toBeFocused();
    await expect(selected).toHaveCSS('outline-style', 'solid');
    await expect(selected).toHaveCSS('outline-width', '2px');
    await expect(selected).toHaveCSS('outline-offset', '2px');
    await expect(selectedFace).toHaveCSS('border-top-width', '1px');
    await page.keyboard.press('ArrowDown');
    const next = page.getByRole('radio', { name: '3 有时（有些）', exact: true });
    await expect(next).toBeFocused();
    await expect(next).toHaveCSS('outline-width', '2px');
    await expect(next.locator('.ds-scale-option__face')).toHaveCSS('border-top-width', '1px');
    await expect(selected).toBeChecked();
    await expect(page.locator('.constitution-position')).toHaveText('已答 1 / 26');
    await expectConstitutionAnswerLayout(page, testInfo);
    await expectConstitutionDisclosures(page, testInfo, { result: false, snapshot: 'present', birthCandidates: 0 });
    await expectConstitutionSegments(page);
    const scan = await scanAccessibility(page);
    await testInfo.attach('constitution-F4-axe-results', { body: JSON.stringify(scan), contentType: 'application/json' });
    expect(scan.violations).toEqual([]);
  });
}

for (const embedded of [false, true]) {
  for (const profile of profiles) {
    test(`constitution shell actions: ${embedded ? 'birth' : 'standalone'}, ${profile.count} biased matches at minimum height`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: 400, height: 640 });
      await page.goto(embedded ? '/yunqi/birth' : '/yunqi/constitution');
      const actions = page.locator('.panel-shell__actions');
      if (embedded) {
        await fillBirthDate(page, '1990-05-12');
        const submit = page.getByRole('form', { name: '出生运气输入' }).getByRole('button', { name: '确认并对照', exact: true });
        await expect(submit).toBeInViewport({ ratio: 1 });
        await submit.click();
        await actions.getByRole('button', { name: '开始体质测评', exact: true }).click();
      }
      const request = await answerConstitution(page, page, { values: profile.values });
      if (profile.count === 7) await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
      await expectViewControls(page, testInfo);
      const response = await request.response();
      expect(response.status()).toBe(200);
      const { data } = await response.json();
      expect(data.matchedTypes).toHaveLength(profile.count);
      expect(data.matchedTypes).not.toContain('balanced');
      const narrowTendency = embedded && profile.count === 6;
      if (narrowTendency) await page.setViewportSize({ width: 320, height: 640 });
      const result = await expectConstitutionResults(page, data);
      await expect(result.locator('.constitution-balanced > .constitution-meta')).toHaveCSS('text-align', 'start');
      if (narrowTendency) {
        const count = await result.locator('.constitution-match-count').boundingBox();
        const tag = await result.getByText('气郁 倾向', { exact: true }).boundingBox();
        expect(tag.y).toBeGreaterThanOrEqual(count.y + count.height);
        expect(Math.abs(tag.x + tag.width - count.x - count.width)).toBeLessThanOrEqual(1);
      }
      if (profile.count === 1) expect(data.tendencyTypes).toEqual(['qi_stagnation', 'special_diathesis']);
      await expectConstitutionResultLayout(result, testInfo);
      if (profile.count === 2 || profile.count === 7 || narrowTendency) await expectDecisionDetails(result, testInfo);
      await expectConstitutionDisclosures(page, testInfo, { result: true, snapshot: 'present', birthCandidates: embedded ? 1 : 0 });
      await expectConstitutionSegments(result);
      if (profile.count === 7) await expectConstitutionMixedReference(result, testInfo);
      await expect(result.locator('.constitution-decision h4')).toHaveText(profile.title);
      await expect(actions.getByRole('button')).toHaveText(['核对作答', '结束并销毁']);
      await expectViewControls(page, testInfo);
      await expectTypeScale(page, testInfo);
      const scan = await scanAccessibility(page);
      await testInfo.attach('constitution-F5-axe-results', { body: JSON.stringify(scan), contentType: 'application/json' });
      expect(scan.violations).toEqual([]);
      await screenshot(page, testInfo, `${embedded ? 'birth' : 'standalone'}-${profile.count}-matches-result`);
      const bounds = await actions.boundingBox();
      await page.getByRole('main').evaluate(content => { content.scrollTop = content.scrollHeight; });
      await expect(page.locator('.panel-shell__footer')).toHaveAttribute('inert', '');
      await expect(actions).toBeInViewport({ ratio: 1 });
      expect(await actions.boundingBox()).toMatchObject({ x: bounds.x, width: bounds.width, height: bounds.height });
      expect(await actions.evaluate(element =>
        element.parentElement.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom)).toBeCloseTo(0, 0);
      expect(await actions.evaluate(element => element.previousElementSibling.matches('.panel-shell__content') && element.nextElementSibling.matches('.panel-shell__footer'))).toBe(true);
      const backToTop = page.getByRole('button', { name: '返回顶部', exact: true });
      await expect(backToTop).toBeInViewport({ ratio: 1 });
      // Visibility can be reached while the return-to-top reveal is still in flight.
      await waitForAnimations(page);
      const backBox = await backToTop.boundingBox();
      expect(backBox.y + backBox.height).toBeLessThanOrEqual((await actions.boundingBox()).y - 20);
      await result.getByText('本次对照快照与候选区间', { exact: true }).focus();
      await page.keyboard.press('Tab');
      await expect(actions.getByRole('button', { name: '核对作答', exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(actions.getByRole('button', { name: '结束并销毁', exact: true })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(actions.getByRole('button', { name: '核对作答', exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(result).toHaveCount(0);
      const list = page.getByRole('list', { name: '已作答题目' });
      await expect(list.getByRole('button')).toHaveCount(26);
      await expect(list.getByRole('button').first()).toBeFocused();
      const reviewContent = page.getByRole('main', { name: '核对作答', exact: true });
      await reviewContent.evaluate(content => { content.scrollTop = 72; });
      await expect(page.locator('#yunqi-panel')).toHaveAttribute('data-header-glass', '');
      const scrollLane = await reviewContent.evaluate(content => {
        const toolbar = content.previousElementSibling.querySelector('.panel-shell__drilldown');
        const { top, bottom, right: toolbarRight } = toolbar.getBoundingClientRect();
        const { right } = content.getBoundingClientRect();
        const gutterWidth = content.offsetWidth - content.clientWidth;
        const y = (top + bottom) / 2;
        const offsets = [0.5, Math.max(0.5, gutterWidth - 0.5)];
        const covered = offsets.some(offset => document.elementFromPoint(right - offset, y)?.closest('.panel-shell__navigation'));
        return { scrollable: content.scrollHeight > content.clientHeight, gutterWidth, clearance: right - toolbarRight, covered };
      });
      await testInfo.attach('constitution-review-scrollbar', { body: JSON.stringify(scrollLane), contentType: 'application/json' });
      if (scrollLane.gutterWidth > 0) {
        await testInfo.attach('constitution-review-scrollbar-view', { body: await page.screenshot({ scale: 'css' }), contentType: 'image/png' });
      }
      expect(scrollLane).toMatchObject({ scrollable: true, covered: false });
      expect(scrollLane.clearance).toBeGreaterThanOrEqual(Math.max(1, scrollLane.gutterWidth));
      const fourthAnswer = list.getByRole('button', { name: /^第 4 题/ });
      await fourthAnswer.hover();
      await expect(fourthAnswer).toHaveCSS('cursor', 'pointer');
      await fourthAnswer.click();
      await expect(page.locator('.constitution-question-title')).toBeFocused();
      await expect(page.locator('.constitution-question-number')).toHaveText('第 4 / 26 题');
      await screenshot(page, testInfo, `${embedded ? 'birth' : 'standalone'}-${profile.count}-matches-edit`);
      await page.getByRole('button', { name: '取消修改', exact: true }).click();
      await expect(actions.getByRole('button', { name: '核对作答', exact: true })).toBeFocused();
      const bar = actions.locator('.constitution-actions');
      const trigger = bar.getByRole('button', { name: '结束并销毁', exact: true });
      if (profile.count === 7) {
        await waitForAnimations(page);
        const [buttonBox, rowBox] = await Promise.all([trigger.boundingBox(), bar.boundingBox()]);
        await openDestroyCapsule(bar, trigger, buttonBox, rowBox, testInfo);
      } else await trigger.click();
      await confirmConstitutionDestruction(page);
      await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
      await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
    });
  }
}
