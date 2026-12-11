import { test, expect, settle, screenshot, expectCompactTimes, scanAccessibility, expectNoPersonalDataInUrl, waitForAnimations } from './fixtures.mjs';
import { expectBirthComparison, expectBirthMirror, expectBirthReadings, expandBirthInput, fillBirthDate, expectBirthDate } from './birth-helpers.mjs';
import { answerConstitution, expectConstitutionResults, confirmConstitutionDestruction } from './constitution-helpers.mjs';
import { expectClassicsCards } from './visual-assertions.mjs';

async function expectBirthSheetSettled(sheet) {
  const scrim = sheet.locator('.birth-sheet__scrim');
  await expect(scrim).toHaveCSS('background-color', 'rgba(18, 20, 28, 0.36)');
  await expect(scrim).toHaveCSS('opacity', '1');
}

async function compareBirth(page, birthDate = '1990-05-12', discardedAnswers = 0) {
  if (!(await page.getByRole('form', { name: '出生运气输入' }).count()) && await page.getByRole('button', { name: '修改', exact: true }).count()) await expandBirthInput(page);
  await fillBirthDate(page, birthDate);
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison'));
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  if (discardedAnswers) {
    const warning = page.getByRole('alertdialog');
    await expect(warning).toContainText(`已答的 ${discardedAnswers} 题`);
    await expect(warning.getByRole('button', { name: '取消' })).toBeFocused();
    await warning.getByRole('button', { name: '确认替换' }).click();
  }
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  await expect(page.getByRole('region', { name: '出生与当前运气对照结果' })).toBeVisible();
  return data;
}

// 2-constraints.md: the medical-boundary notice must stay on screen with every disease passage,
// including after scrolling the readings and expanding long passages.
async function expectBirthNoticePinned(page, reading) {
  const notice = reading.getByText('出生时令结构不等于体质，原文病候是文献线索而非发病预测。请与体质量表、四诊互参。', { exact: true });
  await expect(notice).toHaveCount(1);
  const readings = reading.getByRole('region', { name: '出生原文阅读区', exact: true });
  for (const position of ['bottom', 'top']) {
    await readings.evaluate((element, to) => { element.scrollTop = to === 'bottom' ? element.scrollHeight : 0; }, position);
    await expect(notice).toBeInViewport({ ratio: 1 });
  }
  expect(await page.locator('.panel-shell__content').evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
}

test('birth-linked birth assessment reads matching annual and period passages, scores once and clears its session', async ({ page, diagnostics, motionMode }, testInfo) => {
  await page.goto('/yunqi/birth');
  const data = await compareBirth(page);
  await expectBirthComparison(page, data);
  await expectBirthMirror(page);
  expect(data.candidates).toHaveLength(1);
  expect(diagnostics.requests.filter(request => request.url.includes('/constitution/'))).toHaveLength(0);

  const allReadings = page.getByRole('link', { name: '全部原文', exact: true });
  await allReadings.focus();
  await allReadings.press('Enter');
  await expect(page).toHaveURL(/\/yunqi\/birth\/classics(?:\?motion=off)?$/);
  await expect(page.getByRole('navigation', { name: '工作台导航' })).toHaveCount(0);
  const reading = page.getByRole('region', { name: '先天原文与释义', exact: true });
  const historical = reading.locator('.birth-reading-candidate').first();
  await expect(reading.getByRole('button', { name: '出生阶段', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expectBirthReadings(historical, data.candidates[0].learning.currentPassages);
  await expectClassicsCards(page, testInfo);
  await expect(reading.locator('.classics-card--current')).toHaveCount(0);
  await expect(historical.getByText('出生阶段', { exact: true })).toBeVisible();
  await expect(historical.getByText('当下阶段', { exact: true })).toHaveCount(0);
  await reading.getByRole('button', { name: '全年', exact: true }).click();
  await expectBirthReadings(historical, data.candidates[0].learning.annualPassages);
  const current = reading.locator('.birth-current-readings');
  await expect(current).not.toHaveAttribute('open');
  await current.locator(':scope > summary').focus();
  await current.locator(':scope > summary').press('Space');
  await expectBirthReadings(current, [...data.current.annualPassages, ...data.current.currentPassages]);
  await expectBirthNoticePinned(page, reading);
  await current.locator(':scope > summary').press('Enter');
  await expect(current).not.toHaveAttribute('open');
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 400, height: 640 });
  await waitForAnimations(page);
  const panelReading = await reading.evaluate(element => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
    quotes: [...element.querySelectorAll('blockquote')].filter(quote => quote.getClientRects().length).map(quote => ({ width: quote.clientWidth, scroll: quote.scrollWidth })),
  }));
  expect(panelReading.page).toBeLessThanOrEqual(panelReading.viewport + 1);
  for (const quote of panelReading.quotes) expect(quote.scroll).toBeLessThanOrEqual(quote.width + 1);
  await expectBirthNoticePinned(page, reading);
  await screenshot(page, testInfo, 'birth-classical-reading-min-height');
  await page.setViewportSize(originalViewport);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(allReadings).toBeFocused();
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);

  const start = page.getByRole('button', { name: '开始体质测评', exact: true });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
  await expect(page.getByRole('link', { name: '体质量表' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: '本次体质测评', exact: true })).toBeFocused();
  const session = page.getByRole('region', { name: '本次对照体质测评', exact: true });
  await expect(session.getByRole('radio', { name: '男性量表', exact: true })).toBeVisible();
  await expect(page.getByRole('form', { name: '中医体质量表', exact: true })).toHaveCount(1);
  await expect(page.locator('form form')).toHaveCount(0);
  const context = page.getByRole('complementary', { name: '本次测评对照背景', exact: true });
  await expect(context).toBeVisible();
  await expect(context.locator('dd').first()).toContainText(data.current.facts.currentStep.guestQi);
  await expect(session.locator('.constitution-time-details')).toHaveCount(0);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/constitution/questionnaire'))).toHaveLength(1);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/constitution/assess'))).toHaveLength(0);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/current'))).toHaveLength(0);

  const scoreRequest = await answerConstitution(page, session);
  const scoreResponse = await scoreRequest.response();
  expect(scoreResponse.status()).toBe(200);
  const { data: assessment } = await scoreResponse.json();
  const results = await expectConstitutionResults(page, assessment, session);
  const scoreRequests = diagnostics.requests.filter(request => request.url.endsWith('/constitution/assess'));
  expect(scoreRequests).toHaveLength(1);
  const requestBody = JSON.parse(scoreRequests[0].body);
  expect(Object.keys(requestBody).sort()).toEqual(['answers', 'questionnaireId', 'sex']);
  expect(Object.keys(requestBody.answers)).toHaveLength(26);
  await results.scrollIntoViewIfNeeded();
  const scan = await scanAccessibility(page);
  await testInfo.attach('birth-assessment-axe-results', { body: JSON.stringify(scan, null, 2), contentType: 'application/json' });
  expect(scan.violations.map(violation => ({ id: violation.id, targets: violation.nodes.map(node => node.target) }))).toEqual([]);
  await screenshot(page, testInfo, 'birth-assessment-nine-results');

  const actions = page.locator('.panel-shell__actions');
  const end = actions.getByRole('button', { name: '结束并销毁', exact: true });
  await page.locator('.constitution-context-details > summary').focus();
  await page.keyboard.press('Tab');
  await expect(actions.getByRole('button', { name: '核对作答', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(end).toBeFocused();
  await page.keyboard.press('Enter');
  await confirmConstitutionDestruction(page, true);
  await expect(results).toHaveCount(0);
  await expect(end).toHaveCount(0);
  await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
  await expect(session.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
  await expect(page.getByRole('radio', { name: '男性量表', exact: true })).not.toBeChecked();
  await expect(page.getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '体质测评结果', exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: '女性量表', exact: true }).click();
  await expect(page.getByRole('img', { name: /已答 0 \/ 26/ })).toBeVisible();
  await expect(page.locator('.constitution-answer-form .constitution-actions').getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(1);
  await page.locator('.constitution-question-screen').first().getByRole('radio').first().click();
  await expect(page.getByRole('img', { name: /已答 1 \/ 26/ })).toBeVisible();
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await allReadings.click();
  await expect(page.getByRole('form', { name: '中医体质量表', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.getByRole('button', { name: '继续作答 · 已答 1/26' }).click();
  await expect(page.getByRole('img', { name: /已答 1 \/ 26/ })).toBeVisible();
  await expect(page.locator('.constitution-edition-badge')).toHaveText('女性版');
  const dimensions = page.getByRole('button', { name: '体质维度作答进度' });
  if (await dimensions.getAttribute('aria-expanded') === 'true') await dimensions.click();
  const ribbon = page.getByRole('progressbar', { name: '量表作答进度' });
  await expect(ribbon).toHaveAttribute('value', '1');
  await dimensions.click();
  await expect(ribbon).toHaveCount(0);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await compareBirth(page, '1990-05-13', 1);
  await expect(session.getByRole('form', { name: '中医体质量表', exact: true })).toHaveCount(0);
  await expect(start).not.toHaveAttribute('aria-expanded');
  await start.click();
  await expect(page.getByRole('radio', { name: '女性量表', exact: true })).not.toBeChecked();
  await expect(page.locator('.constitution-question-screen')).toHaveCount(0);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
  await page.getByRole('button', { name: '确认清空', exact: true }).click();
  await expect(session).toHaveCount(0);
  await expect(page.getByRole('region', { name: '出生与当前运气对照结果' })).toHaveCount(0);
  expectNoPersonalDataInUrl(page, motionMode);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/current'))).toHaveLength(0);
});

test('a linked answer survives Escape, an unchanged birth submission and a round trip to its excerpt', async ({ page, diagnostics }) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await page.locator('.constitution-question-screen [role="radio"]').nth(2).click();
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  const clear = page.getByRole('button', { name: '清空本次资料', exact: true });
  await clear.click();
  const warning = page.getByRole('alertdialog', { name: '清空本次资料？' });
  await expect(warning).toHaveAccessibleDescription(/已答的 1 题/);
  await expect(warning.getByRole('button', { name: '取消' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(clear).toBeFocused();
  await expandBirthInput(page);
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  const resume = page.getByRole('button', { name: '继续作答 · 已答 1/26' });
  await expect(resume).toBeVisible();
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);
  const excerpt = page.getByRole('link', { name: /^读原文 ·/ }).first();
  await excerpt.click();
  await expect(page.getByRole('button', { name: '全年', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.birth-reading-candidate h3:focus')).toBeInViewport();
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(excerpt).toBeFocused();
  await resume.click();
  await expect(page.getByRole('img', { name: /已答 1 \/ 26 题，当前第 2/ })).toBeVisible();
});

test('the closing birth drawer releases focus and hits immediately, including a rapid reopen', async ({ page }) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  const modify = page.getByRole('button', { name: '修改', exact: true });
  await expandBirthInput(page);
  const sheet = page.getByRole('dialog', { name: '修改出生信息' });
  await expect(sheet).toBeVisible();
  const outcome = await sheet.evaluate(async dialog => {
    const trigger = [...document.querySelectorAll('.birth-input-summary button')].find(button => button.textContent === '修改');
    dialog.querySelector('[aria-label="关闭修改"]').click();
    await Promise.resolve();
    const rect = trigger.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const focused = document.activeElement === trigger;
    const released = !dialog.open && trigger.contains(hit);
    const animating = dialog.getAnimations().some(animation => animation.playState === 'running');
    if (released) hit.click();
    return { focused, released, animating, full: document.querySelector('.theme-root').dataset.motion === 'full' };
  });
  expect(outcome.focused).toBe(true);
  expect(outcome.released).toBe(true);
  if (outcome.full) expect(outcome.animating).toBe(true);
  await expect(sheet.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modify).toBeFocused();
});

test('wheel over the birth drawer scrim keeps the opener visible after Escape in a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/yunqi/birth');
  const form = page.getByRole('form', { name: '出生运气输入' });
  await form.getByRole('radio', { name: '按出生年份' }).click();
  await form.getByRole('textbox', { name: '年', exact: true }).fill('1990');
  await form.getByRole('button', { name: '仅按年份对照' }).click();
  const modify = page.getByRole('button', { name: '修改', exact: true });
  await modify.click();
  const sheet = page.getByRole('dialog', { name: '修改出生信息' });
  await expectBirthSheetSettled(sheet);
  const before = await page.evaluate(() => ({
    top: scrollY, remaining: document.scrollingElement.scrollHeight - innerHeight - scrollY,
  }));
  expect(before.remaining).toBeGreaterThan(150);
  await page.mouse.move(160, 22);
  await sheet.evaluate(dialog => {
    dialog.addEventListener('wheel', event => {
      if (event.isTrusted) requestAnimationFrame(() => requestAnimationFrame(() => { dialog.dataset.testWheelPainted = ''; }));
    }, { passive: true, once: true });
  });
  await page.mouse.wheel(0, 330);
  await expect(sheet).toHaveAttribute('data-test-wheel-painted', '');
  expect(await page.evaluate(() => scrollY)).toBe(before.top);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(modify).toBeFocused();
  await expect(modify).toBeInViewport({ ratio: 1 });
});

test('birth overlay motion keeps the modal centred and the edit sheet follows the handle', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  await page.evaluate(() => {
    window.birthOverlayTimings = [];
    document.addEventListener('animationstart', event => {
      if (!['birth-sheet-dismiss', 'birth-sheet-scrim-dismiss'].includes(event.animationName)) return;
      const effect = event.target.getAnimations().find(animation => animation.animationName === event.animationName)?.effect;
      if (effect) {
        window.birthOverlayTimings.push([event.animationName, effect.getTiming().duration, effect.getTiming().delay]);
        if (event.animationName === 'birth-sheet-scrim-dismiss') window.birthSheetRelease = Number(effect.getKeyframes()[0].opacity);
      }
    });
    document.addEventListener('transitionrun', event => {
      const name = event.target.matches('.birth-sheet__panel') && event.propertyName === 'transform' ? 'birth-sheet-transform'
        : event.target.matches('.birth-sheet__scrim') && event.propertyName === 'opacity' ? 'birth-sheet-opacity'
        : event.propertyName === '--birth-modal-amount' ? event.propertyName : undefined;
      if (!name) return;
      const effect = event.target.getAnimations().find(animation => animation.transitionProperty === event.propertyName)?.effect;
      if (effect) {
        const { duration, delay } = effect.getTiming();
        window.birthOverlayTimings.push([name, duration, delay]);
      }
    });
  });
  const clear = page.getByRole('button', { name: '清空本次资料', exact: true });
  await clear.click();
  const modal = page.getByRole('alertdialog', { name: '清空本次资料？' });
  await expect(modal.getByRole('button', { name: '取消' })).toBeFocused();
  await expect(modal).toHaveCSS('background-color', 'rgba(18, 20, 28, 0.42)');
  // The scrim can round to its final alpha while the window is still scaling.
  await expect.poll(() => modal.locator('.birth-impact__window').boundingBox())
    .toEqual({ x: 60, y: 250, width: 280, height: 140 });
  await modal.getByRole('button', { name: '关闭确认框' }).click();
  await expect(clear).toBeFocused();
  await expect(page.getByRole('table').first()).toBeVisible();

  const modify = page.getByRole('button', { name: '修改', exact: true });
  await modify.click();
  const sheet = page.getByRole('dialog', { name: '修改出生信息' });
  const panel = sheet.locator('.birth-sheet__panel');
  const handle = sheet.locator('.birth-sheet__handle');
  await expectBirthSheetSettled(sheet);
  const original = await panel.boundingBox();
  const grip = await handle.boundingBox();
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 42);
  await expect.poll(async () => (await panel.boundingBox()).y - original.y).toBeCloseTo(42, 0);
  expect(await sheet.locator('.birth-sheet__scrim').evaluate(node => Number(getComputedStyle(node).opacity))).toBeCloseTo(1 - 42 / original.height, 3);
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox()).y).toBeCloseTo(original.y, 0);
  await expect(sheet.getByRole('textbox', { name: '年', exact: true })).toHaveValue('1990');

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 140, { steps: 3 });
  await page.mouse.up();
  await expect(modify).toBeFocused();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.birth-edit-sheet')).toHaveCount(0);
  const timings = await page.evaluate(() => window.birthOverlayTimings);
  if (motionMode === 'full') {
    expect(await page.evaluate(() => window.birthSheetRelease)).toBeCloseTo(1 - 140 / original.height, 3);
    expect(timings).toEqual(expect.arrayContaining([
      ['--birth-modal-amount', 320, 0], ['--birth-modal-amount', 280, 0],
      ['birth-sheet-transform', 400, 50], ['birth-sheet-opacity', 400, 50],
      ['birth-sheet-dismiss', 600, 0], ['birth-sheet-scrim-dismiss', 600, 0],
    ]));
  } else expect(timings).toEqual([]);
  await expect(page.getByRole('table').first()).toBeVisible();
});

test('focused birth sheet follows the reference position and scrim throughout entry and dismissal', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  const modify = page.getByRole('button', { name: '修改', exact: true });
  if (motionMode !== 'full') {
    await modify.click();
    const sheet = page.getByRole('dialog', { name: '修改出生信息' });
    await expect(sheet.getByRole('textbox', { name: '年', exact: true })).toBeFocused();
    expect(await sheet.evaluate(node => node.getAnimations({ subtree: true })
      .filter(animation => [node, ...node.children].includes(animation.effect?.target)).length)).toBe(0);
    await expectBirthSheetSettled(sheet);
    await page.keyboard.press('Escape');
    await expect(modify).toBeFocused();
    return;
  }
  const curves = await modify.evaluate(async trigger => {
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    trigger.click();
    await nextFrame();
    const dialog = document.querySelector('.birth-edit-sheet');
    const panel = dialog.querySelector('.birth-sheet__panel');
    const scrim = dialog.querySelector('.birth-sheet__scrim');
    async function sample(opening, times, holdAt) {
      let animations;
      for (let i = 0; i < 8; i++) {
        await nextFrame();
        animations = [
          panel.getAnimations().find(anim => opening ? anim.transitionProperty === 'transform' : anim.animationName === 'birth-sheet-dismiss'),
          scrim.getAnimations().find(anim => opening ? anim.transitionProperty === 'opacity' : anim.animationName === 'birth-sheet-scrim-dismiss'),
        ];
        if (animations.every(Boolean)) break;
      }
      if (!animations.every(Boolean)) throw new Error(`Sheet has no complete ${opening ? 'entry' : 'exit'} animation pair`);
      await Promise.all(animations.map(animation => animation.ready));
      for (const animation of animations) animation.pause();
      await Promise.all(animations.map(animation => animation.ready));
      const samples = times.map(time => {
        for (const animation of animations) animation.currentTime = time;
        const box = panel.getBoundingClientRect();
        const style = getComputedStyle(scrim);
        const alpha = Number(style.backgroundColor.match(/([.\d]+)\)$/)[1]) * Number(style.opacity);
        return { time, height: box.height, top: box.top, bottom: dialog.getBoundingClientRect().bottom,
          alpha, scrollTop: dialog.scrollTop };
      });
      for (const animation of animations) {
        if (holdAt === undefined) animation.finish();
        else animation.currentTime = holdAt;
      }
      return samples;
    }
    const opening = await sample(true, [0, 50, 150, 250, 350, 450]);
    const focused = document.activeElement.getAttribute('aria-label');
    dialog.querySelector('[aria-label="关闭修改"]').click();
    await nextFrame();
    const closing = await sample(false, [0, 150, 300, 450, 599], 300);
    const before = panel.getBoundingClientRect().top;
    const beforeOpacity = Number(getComputedStyle(scrim).opacity);
    trigger.click();
    await nextFrame();
    const after = panel.getBoundingClientRect().top;
    return { opening, closing, focused, reopenJump: after - before,
      reopenOpacityJump: Number(getComputedStyle(scrim).opacity) - beforeOpacity };
  });
  expect(curves.focused).toBe('年');
  expect(Math.abs(curves.reopenJump), 'reopening midway preserves the painted position').toBeLessThan(.15);
  expect(Math.abs(curves.reopenOpacityJump), 'reopening midway preserves the scrim').toBeLessThan(.003);
  for (const opening of [true, false]) {
    for (const frame of opening ? curves.opening : curves.closing) {
      const t = opening ? Math.max(0, (frame.time - 50) / 400) : frame.time / 600;
      const amount = opening ? 1 - (1 - t) ** 3 : t < .5 ? 1 - 4 * t ** 3 : 4 * (1 - t) ** 3;
      expect(frame.scrollTop).toBe(0);
      expect(Math.abs(frame.top - (frame.bottom - frame.height * amount)), `top at ${frame.time}ms`).toBeLessThan(.15);
      expect(Math.abs(frame.alpha - .36 * amount), `scrim at ${frame.time}ms`).toBeLessThan(.003);
    }
  }
});

test('the 542 by 191 reference sheet is 136px tall and the full birth form submits at 400 by 640', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  await page.getByRole('button', { name: '修改', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '修改出生信息' });
  const panel = sheet.locator('.birth-sheet__panel');
  await expectBirthSheetSettled(sheet);
  await page.setViewportSize({ width: 542, height: 191 });
  await expect.poll(() => panel.boundingBox()).toEqual({ x: 0, y: 55, width: 542, height: 136 });
  await page.screenshot({ path: testInfo.outputPath('bottom-sheet-reference.png') });

  await page.setViewportSize({ width: 400, height: 640 });
  const rect = await panel.boundingBox();
  expect(rect.x).toBe(0);
  expect(rect.width).toBe(400);
  expect(rect.y + rect.height).toBe(640);
  expect(rect.height).toBeLessThanOrEqual(640 * 136 / 191);
  await fillBirthDate(page, '1991-07-03');
  const submit = sheet.getByRole('button', { name: '确认并对照', exact: true });
  await expect(submit).toBeEnabled();
  await submit.scrollIntoViewIfNeeded();
  const submitBox = await submit.boundingBox();
  expect(submitBox.y).toBeGreaterThanOrEqual(rect.y);
  expect(submitBox.y + submitBox.height).toBeLessThanOrEqual(640);
  await submit.click();
  await expect(page.getByRole('group', { name: '出生资料摘要' })).toContainText('1991-07-03');
});

test.describe('touch editing', () => {
  test.use({ hasTouch: true });
  test('a cancelled touch drag keeps the draft and a completed drag discards it', async ({ page, context }) => {
    await page.goto('/yunqi/birth');
    await compareBirth(page);
    const modify = page.getByRole('button', { name: '修改', exact: true });
    await modify.click();
    const sheet = page.getByRole('dialog', { name: '修改出生信息' });
    const year = sheet.getByRole('textbox', { name: '年', exact: true });
    await year.fill('1998');
    await expectBirthSheetSettled(sheet);
    const handle = sheet.locator('.birth-sheet__handle');
    const rect = await handle.boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const cdp = await context.newCDPSession(page);
    try {
      for (const end of ['touchCancel', 'touchEnd']) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 144 }] });
        await expect(sheet).toHaveAttribute('data-dragging', '');
        await cdp.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
        if (end === 'touchCancel') {
          await expect(year).toHaveValue('1998');
          await expectBirthSheetSettled(sheet);
        }
      }
    } finally { await cdp.detach(); }
    await expect(modify).toBeFocused();
    await expect(page.getByRole('group', { name: '出生资料摘要' })).toContainText('1990-05-12');
  });
});

test('birth-linked assessment ignores an older real scoring response after birth inputs create a new session', async ({ page, diagnostics }) => {
  await page.goto('/yunqi/birth');
  await compareBirth(page);
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  const session = page.getByRole('region', { name: '本次对照体质测评', exact: true });
  let releaseResponse;
  let receivedResponse;
  const hold = new Promise(resolve => { releaseResponse = resolve; });
  const reachedBackend = new Promise(resolve => { receivedResponse = resolve; });
  // The body and status come from the real Service; only delivery timing is controlled.
  await page.route('**/api/v1/constitution/assess', async route => {
    const response = await route.fetch();
    receivedResponse(response.status());
    await hold;
    await route.fulfill({ response });
  });
  try {
    const submitted = await answerConstitution(page, session);
    const oldResponse = submitted.response();
    expect(await reachedBackend).toBe(200);
    await expect(session.getByRole('status')).toHaveText('正在按量表规则计分');
    await page.getByRole('link', { name: '先天对照', exact: true }).click();
    await expandBirthInput(page);
    await expect(page.getByRole('textbox', { name: '年', exact: true })).toBeEnabled();
    await compareBirth(page, '1991-06-01', 26);
    await expect(session.getByRole('form', { name: '中医体质量表', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '开始体质测评', exact: true })).not.toHaveAttribute('aria-expanded');
    await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
    await expect(page.getByRole('radio', { name: '男性量表', exact: true })).not.toBeChecked();
    releaseResponse();
    expect((await oldResponse).status()).toBe(200);
    await settle(page);
    await expect(page.getByRole('region', { name: '体质测评结果', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(0);
    await expect(page.locator('.constitution-question-screen')).toHaveCount(0);
    await page.getByRole('radio', { name: '女性量表', exact: true }).click();
    await expect(page.getByRole('img', { name: /已答 0 \/ 26/ })).toBeVisible();
    expect(diagnostics.requests.filter(request => request.url.endsWith('/constitution/assess'))).toHaveLength(1);
    expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/current'))).toHaveLength(0);
  } finally {
    releaseResponse();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('birth comparison retains every real boundary candidate, its canonical interval and one shared questionnaire', async ({ page, diagnostics, motionMode }, testInfo) => {
  await page.goto('/yunqi/birth');
  const storageBefore = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
  const initial = await compareBirth(page);
  // Use the real API's current year boundary, not a second calendar oracle.
  const boundaryDate = initial.current.facts.interval.start.localTime.slice(0, 10);
  const data = await compareBirth(page, boundaryDate);
  expect(data.birthPrecision).toBe('date');
  expect(data.ambiguous).toBe(true);
  expect(data.candidates.length).toBeGreaterThan(1);
  await expectBirthComparison(page, data);
  await expectBirthMirror(page);
  await page.getByRole('link', { name: '全部原文', exact: true }).click();
  const reading = page.getByRole('region', { name: '先天原文与释义', exact: true });
  const candidates = reading.locator('.birth-reading-candidate');
  await expect(candidates).toHaveCount(data.candidates.length);
  for (const [index, candidate] of data.candidates.entries()) {
    await expectBirthReadings(candidates.nth(index), candidate.learning.currentPassages);
    await expect(candidates.nth(index).locator('time').first()).toHaveAttribute('datetime', candidate.from.localTime);
    await expect(candidates.nth(index).locator('time').last()).toHaveAttribute('datetime', candidate.until.localTime);
  }
  await screenshot(page, testInfo, 'birth-boundary-all-originals');
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  await expect(page.getByRole('form', { name: '中医体质量表', exact: true })).toHaveCount(1);
  const context = page.getByRole('complementary', { name: '本次测评对照背景', exact: true });
  await expect(context.getByText(`${data.candidates.length} 个候选`, { exact: true })).toBeVisible();
  const notes = page.locator('.constitution-notes');
  await notes.getByText('本次对照快照与候选区间', { exact: true }).click();
  const candidateDetails = notes.locator('.constitution-birth-candidate');
  await expect(candidateDetails).toHaveCount(data.candidates.length);
  for (const [index, candidate] of data.candidates.entries()) {
    const row = candidateDetails.nth(index);
    await expect(row).toBeVisible();
    await expect(row.locator('.constitution-snapshot__badge[data-boundary]')).toHaveText(`交界日 · ${candidate.label}`);
    await expect(row.locator('time').first()).toHaveAttribute('datetime', candidate.from.localTime);
    await expect(row.locator('time').last()).toHaveAttribute('datetime', candidate.until.localTime);
  }
  expect(diagnostics.requests.filter(request => request.url.endsWith('/constitution/questionnaire'))).toHaveLength(1);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/current'))).toHaveLength(0);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
  await page.getByRole('button', { name: '确认清空', exact: true }).click();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '本次对照体质测评', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual(storageBefore);
  expectNoPersonalDataInUrl(page, motionMode);
  expect(new URL(page.url()).hash).toBe('');
});

test('birth inputs enforce required time, block repeated pending activation and hide results on every edit', async ({ page, diagnostics }) => {
  await page.goto('/yunqi/birth');
  await settle(page);
  expect(diagnostics.requests.filter(item => item.method === 'POST')).toHaveLength(0);
  const date = page.getByRole('textbox', { name: '年', exact: true });
  await fillBirthDate(page, '1990-03-21');
  await page.getByRole('button', { name: /补录时刻/, exact: true }).click();
  const time = page.getByLabel('出生时刻', { exact: true });
  await expect(page.getByRole('button', { name: '确认并对照', exact: true })).toBeDisabled();
  expect(diagnostics.requests.filter(item => item.url.endsWith('/learning/birth-comparison'))).toHaveLength(0);
  await time.fill('09:30');

  let release;
  let received;
  const hold = new Promise(resolve => { release = resolve; });
  const reached = new Promise(resolve => { received = resolve; });
  await page.route(url => url.pathname.endsWith('/learning/birth-comparison'), async route => {
    const response = await route.fetch();
    received(response.status());
    await hold;
    await route.fulfill({ response });
  });
  try {
    let responseDelivered = false;
    const responsePromise = page.waitForResponse(response => response.url().endsWith('/learning/birth-comparison')).then(response => {
      responseDelivered = true;
      return response;
    });
    await page.getByRole('button', { name: '确认并对照', exact: true }).click();
    expect(await reached).toBe(200);
    await expect(date).toBeDisabled();
    await expect(time).toBeDisabled();
    await expect(page.getByRole('button', { name: '时刻不详', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '清空本次资料', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: '正在对照…', exact: true })).toBeDisabled();
    await expect(page.getByRole('form', { name: '出生运气输入' })).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('region', { name: '出生与当前运气对照结果', exact: true })).toHaveCount(0);
    await page.getByRole('form', { name: '出生运气输入' }).evaluate(form => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await page.keyboard.press('Enter');
    const requests = diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'));
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0].body)).toEqual({ birthDate: '1990-03-21', birthTime: '09:30:00' });
    expect(responseDelivered, 'The real response remains held during pending assertions').toBe(false);
    release();
    const response = await responsePromise;
    const { data } = await response.json();
    expect(data.birthPrecision).toBe('time');
    await expectBirthComparison(page, data);
    expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(1);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  }

  const result = page.getByRole('region', { name: '出生与当前运气对照结果', exact: true });
  await expect(page.getByRole('group', { name: '出生资料摘要' })).toContainText('1990-03-21 · 09:30:00 · 修改');
  await expandBirthInput(page);
  await expect(time).toHaveValue('09:30');
  await expect(date).toBeFocused();
  await time.fill('09:31:21');
  await expect(result).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '修改出生信息' })).toBeVisible();
  await compareBirth(page, '1990-03-21');
  await expect(page.getByRole('group', { name: '出生资料摘要' })).toContainText('09:31:21');
  // The outgoing drawer briefly still paints its precise solar-boundary time.
  // Sample the result page after this exit, just as a clinician sees it at rest.
  await expect(page.locator('dialog.birth-edit-sheet')).toBeHidden();
  await expectCompactTimes(page, { birthTime: '09:31:21' });
  await expandBirthInput(page);
  await fillBirthDate(page, '1990-05-21');
  await expect(result).toHaveCount(0);
  await compareBirth(page, '1990-05-21');
  await expandBirthInput(page);
  await fillBirthDate(page, '1990-05-21');
  await page.getByRole('button', { name: /补录时刻/ }).click();
  await page.getByRole('button', { name: '时刻不详', exact: true }).click();
  await expect(result).toHaveCount(0);
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  await expect(result).toBeVisible();
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/birth-comparison'))).toHaveLength(3);
  await page.getByRole('button', { name: '清空本次资料', exact: true }).click();
  await page.getByRole('button', { name: '确认清空', exact: true }).click();
  await expect(result).toHaveCount(0);
  await expectBirthDate(page, '');
  await expect(page.getByRole('button', { name: /补录时刻/ })).toHaveCount(0);
  await expect(time).toHaveCount(0);
  const clearedStatus = page.getByRole('status');
  await expect(clearedStatus).toHaveCount(1);
  await expect(clearedStatus).toHaveText('已清空本次资料');
  await expect(clearedStatus).not.toContainText(/1990|05-12|05-13|09:30|09:31/);
});

test('direct or reloaded birth classics never restore personal data or make an automatic comparison', async ({ page, diagnostics }) => {
  await page.goto('/yunqi/birth/classics');
  await expect(page.getByRole('heading', { name: '原文与释义', exact: true })).toBeVisible();
  await expect(page.getByText('本页尚无出生对照，请先填写出生资料。', { exact: true })).toBeVisible();
  await settle(page);
  expect(diagnostics.requests).toHaveLength(0);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expectBirthDate(page, '');
  await compareBirth(page);
  await page.getByRole('link', { name: '全部原文', exact: true }).click();
  // Full motion commits navigation in the browser's snapshot callback.
  // Click completion alone does not mean reload will use the target URL.
  await expect(page).toHaveURL(/\/yunqi\/birth\/classics(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '原文与释义', exact: true })).toBeVisible();
  const requestCount = diagnostics.requests.length;
  await page.reload();
  await expect(page).toHaveURL(/\/yunqi\/birth\/classics(?:\?motion=off)?$/);
  await expect(page.getByRole('heading', { name: '原文与释义', exact: true })).toBeVisible();
  await expect(page.getByText('本页尚无出生对照，请先填写出生资料。', { exact: true })).toBeVisible();
  await settle(page);
  expect(diagnostics.requests).toHaveLength(requestCount);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expectBirthDate(page, '');
  await expect(page.getByRole('region', { name: '出生与当前运气对照结果', exact: true })).toHaveCount(0);
});
