import { test, expect, loadCurrent, scanAccessibility, waitForAnimations, screenshot, expectNoPersonalDataInUrl } from './fixtures.mjs';
import { fillBirthDate, expectBirthComparison } from './birth-helpers.mjs';
import { answerConstitution, confirmConstitutionDestruction, expectConstitutionResults, chartDimensions, openConstitutionAnswerEdit } from './constitution-helpers.mjs';
import { expectedMotionLevel, expectMotionDurations } from './motion-helpers.mjs';

const ANSWER_HOLD_MS = 140;

test('answer review expands from its button, returns to it and retraces an interrupted morph', async ({ page, motionMode, diagnostics }, testInfo) => {
  const full = motionMode === 'full';
  const timeline = full ? await page.context().newCDPSession(page) : null;
  const speed = playbackRate => timeline?.send('Animation.setPlaybackRate', { playbackRate });
  const pictures = page.locator('[data-motion-outgoing="constitution-review"]');
  const trigger = page.getByRole('button', { name: '核对作答', exact: true });
  const back = page.getByRole('button', { name: '返回', exact: true });
  const list = page.getByRole('list', { name: '已作答题目' });
  const first = list.getByRole('button').first();
  const result = page.getByRole('region', { name: '体质测评结果', exact: true });
  const main = page.getByRole('main');
  const evidence = [];
  const readMorph = (remember = false) => pictures.last().evaluate((surface, remember) => {
    const animation = surface.getAnimations().find(item => item.effect.getKeyframes()[0]?.clipPath);
    if (remember) window.reviewMorphAnimation = animation;
    const { duration, easing } = animation.effect.getTiming();
    return { duration, easing, time: animation.currentTime, rate: animation.playbackRate,
      same: animation === window.reviewMorphAnimation, clip: getComputedStyle(surface).clipPath,
      bounds: surface.getBoundingClientRect().toJSON(),
      frames: animation.effect.getKeyframes().map(frame => frame.clipPath) };
  }, remember);
  const expectBounds = (clip, box, viewport) => {
    const insets = clip.match(/^inset\((.*?) round /)[1].split(' ').map(Number.parseFloat);
    const edges = [insets[0], insets[1] ?? insets[0], insets[2] ?? insets[0], insets[3] ?? insets[1] ?? insets[0]];
    for (const [index, edge] of [box.y - viewport.top, viewport.right - box.x - box.width,
      viewport.bottom - box.y - box.height, box.x - viewport.left].entries()) expect(edges[index]).toBeCloseTo(edge, 0);
  };

  await timeline?.send('Animation.enable');
  await page.goto('/yunqi/constitution');
  await answerConstitution(page);
  await expect(result).toBeVisible();
  await waitForAnimations(page);
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await main.evaluate(element => { element.scrollTop = 112; });
      // The native scroll event can start the footer transition after scrollTop
      // is written. Sample the reading position once its space is released.
      await expect(page.locator('#yunqi-panel')).toHaveAttribute('data-footer-hidden', '');
      await expect.poll(() => page.locator('.panel-shell__footer').evaluate(footer => {
        const style = getComputedStyle(footer);
        return Number.parseFloat(style.marginBlockStart) + Number.parseFloat(style.height);
      })).toBe(0);
      await waitForAnimations(page);
      const savedScroll = await main.evaluate(element => element.scrollTop);
      expect(savedScroll).toBeGreaterThan(0);
      const anchor = await trigger.boundingBox();
      await speed(0.12);
      if (full) await page.evaluate(() => {
        // Counting descendants in the mounted picture would miss an expensive
        // whole-list clone followed by trimming. Observe actual deep copies.
        const clone = Node.prototype.cloneNode;
        const copied = [];
        Node.prototype.cloneNode = function (deep) {
          if (deep && this instanceof Element) {
            if (this.matches('.constitution-answer-list > li')) copied.push(this);
            else copied.push(...this.querySelectorAll('.constitution-answer-list > li'));
          }
          return clone.call(this, deep);
        };
        window.finishReviewCopies = () => {
          Node.prototype.cloneNode = clone;
          delete window.finishReviewCopies;
          return copied;
        };
      });
      await trigger.click();
      await expect(first).toBeFocused();
      await expect(result).toHaveCount(0);
      if (full) {
        const rows = await list.evaluate(element => {
          const copied = window.finishReviewCopies();
          const main = element.closest('main');
          const { top, bottom } = main.getBoundingClientRect();
          const covered = Number.parseFloat(getComputedStyle(main).scrollPaddingBlockStart) || 0;
          const live = [...element.children];
          const visible = live.filter(row => {
            const box = row.getBoundingClientRect();
            return box.bottom > top + covered && box.top < bottom;
          });
          return { total: live.length, visible: visible.map(row => live.indexOf(row)), copied: copied.map(row => live.indexOf(row)) };
        });
        expect(rows.total).toBe(26);
        expect(rows.visible.length).toBeGreaterThan(0);
        expect(rows.visible.length).toBeLessThan(rows.total);
        expect(rows.copied).toEqual(rows.visible);
        const forward = await readMorph();
        const reading = await main.boundingBox();
        const target = await list.boundingBox();
        const visibleList = { ...target, height: Math.min(target.height, reading.y + reading.height - target.y) };
        expect(forward).toMatchObject({ duration: 480, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
        expectBounds(forward.frames[0], anchor, forward.bounds);
        expectBounds(forward.frames[1], visibleList, forward.bounds);
        await speed(1);
        await expect(pictures).toHaveCount(0);
        await speed(0.12);
        await back.click();
        const backward = await readMorph();
        expect(backward).toMatchObject({ duration: 480, easing: forward.easing, frames: [...forward.frames].reverse() });
        await expect(trigger).toBeFocused();
        await speed(1);
        await expect(pictures).toHaveCount(0);

        await speed(0.12);
        await trigger.click();
        const fraction = viewport.width === 390 ? 0.3 : 0.7;
        await expect.poll(async () => (await readMorph()).time).toBeGreaterThanOrEqual(480 * fraction);
        const during = await readMorph(true);
        await page.keyboard.press('Escape');
        const reversed = await readMorph();
        expect(reversed).toMatchObject({ same: true, rate: -1 });
        expect(Math.abs(reversed.time - during.time)).toBeLessThan(65);
        await expect(trigger).toBeFocused();
        await trigger.click();
        expect(await readMorph()).toMatchObject({ same: true, rate: 1 });
        await expect(first).toBeFocused();
        await back.click();
        await speed(1);
        evidence.push({ width: viewport.width, forward, backward, during, reversed });
      } else {
        await expect(pictures).toHaveCount(0);
        await back.click();
      }
      await expect(trigger).toBeFocused();
      await expect(result).toBeVisible();
      await expect.poll(() => main.evaluate(element => element.scrollTop)).toBe(savedScroll);
      await expect(pictures).toHaveCount(0);
    }
  } finally {
    await speed(1);
    await timeline?.detach();
  }
  expect(diagnostics.requests.filter(request => new URL(request.url).pathname.endsWith('/constitution/assess'))).toHaveLength(1);
  if (evidence.length) await testInfo.attach('review-morph-geometry', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
});

test('edition glaze layers and glyph follow the mouse in reverse without moving the hit target', async ({ page, motionMode }) => {
  const editions = page.getByRole('radiogroup', { name: '量表所用性别' });
  async function checkHover(level) {
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', level);
    const cards = editions.getByRole('radio');
    await expect(cards).toHaveCount(2);
    // The questionnaire and current facts load independently; the loading row above the cards is transient.
    await expect(page.getByRole('complementary', { name: '本次测评对照背景' }).locator('.constitution-context-fact').first()).toBeVisible();
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await waitForAnimations(page);
      const measure = () => card.evaluate(node => {
        const cardBox = node.getBoundingClientRect();
        const foreground = node.querySelector('.constitution-edition-foreground').getBoundingClientRect();
        const translation = element => {
          const transform = getComputedStyle(element).transform;
          const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
          return [matrix.m41, matrix.m42];
        };
        return {
          card: cardBox.toJSON(),
          foregroundY: foreground.y - cardBox.y,
          layers: [...node.querySelectorAll('[data-depth]')].map(translation),
          glyph: translation(node.querySelector('.constitution-edition-icon')),
        };
      });
      const before = await measure();
      expect(before.layers).toEqual([[0, 0], [0, 0], [0, 0]]);
      const { x, y, width, height } = before.card;
      const mouseX = Math.floor(x + width * .8);
      const mouseY = Math.floor(y + height * .2);
      await page.mouse.move(mouseX, mouseY);
      if (level === 'full') {
        const expected = [[4, 3], [8, 6], [13, 10]].map(([dx, dy]) => [
          (1 - 2 * (mouseX - x) / width) * dx,
          (1 - 2 * (mouseY - y) / height) * dy,
        ]);
        await expect.poll(async () => (await measure()).layers.every(([dx, dy], index) =>
          Math.abs(dx - expected[index][0]) < .06 && Math.abs(dy - expected[index][1]) < .06)).toBe(true);
      }
      const after = await measure();
      expect(after.card).toEqual(before.card);
      expect(after.glyph).toEqual(after.layers[2]);
      if (level === 'full') {
        expect(after.foregroundY - before.foregroundY).toBeCloseTo(-1.5, 1);
        await page.mouse.down();
        await expect(card.locator('.constitution-edition-surface')).toHaveCSS('transform', 'matrix(0.988, 0, 0, 0.988, 0, 0)');
        expect((await measure()).card).toEqual(before.card);
      } else {
        expect(after.layers).toEqual(before.layers);
        expect(after.foregroundY).toBe(before.foregroundY);
      }
      await page.mouse.move(0, 0);
      if (level === 'full') await page.mouse.up();
      await expect.poll(async () => (await measure()).layers).toEqual(before.layers);
      expect((await measure()).glyph).toEqual([0, 0]);
      await expect(card).not.toBeChecked();
    }
    if (level === 'full') {
      const male = editions.getByRole('radio', { name: '男性量表' });
      await male.hover({ position: { x: 26, y: 26 } });
      const retainedLayer = page.locator('.constitution-edition[data-edition="male"] [data-depth="near"]');
      const retainedGlyph = page.locator('.constitution-edition[data-edition="male"] .constitution-edition-icon');
      await expect(retainedLayer).not.toHaveCSS('transform', 'none');
      await expect(retainedGlyph).not.toHaveCSS('transform', 'none');
      await page.getByRole('link', { name: '当下运气', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(editions).toBeHidden();
      await expect(retainedLayer).toHaveCSS('transform', 'none');
      await expect(retainedGlyph).toHaveCSS('transform', 'none');
    }
  }
  await page.goto('/yunqi/constitution');
  await checkHover(expectedMotionLevel(motionMode));
  if (motionMode === 'reduced') {
    await page.getByRole('link', { name: '当下运气', exact: true }).click();
    await page.getByText('动效设置', { exact: true }).click();
    await page.getByRole('radio', { name: '标准', exact: true }).click();
    await page.getByRole('link', { name: '体质量表', exact: true }).click();
    await checkHover('full');
  }
});

test('forced colors keeps edition focus and the later question progress and check visible', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/yunqi/constitution');
  const female = page.getByRole('radio', { name: '女性量表', exact: true });
  await female.focus();
  await expect(female).toHaveCSS('outline-style', 'solid');
  await expect(female.locator('.constitution-edition-surface')).toBeHidden();
  await female.press('Enter');
  await expect(page.getByText('女性版', { exact: true })).toBeVisible();
  await expect(page.locator('.constitution-question-title')).toBeFocused();
  await page.keyboard.press('1');
  await expect(page.locator('.constitution-question-number')).toHaveText('第 2 / 26 题');
  const ribbon = page.getByRole('progressbar', { name: '量表作答进度' });
  await expect(ribbon).toHaveAttribute('value', '1');
  await expect(ribbon).toHaveCSS('height', '3px');
  await expect(ribbon).toHaveCSS('forced-color-adjust', 'none');
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.keyboard.press('4');
  const selected = page.getByRole('radio', { name: /^4 / });
  await expect(selected).toBeChecked();
  expect(await selected.locator('.ds-scale-option__key').evaluate(el => getComputedStyle(el, '::after').content)).toBe('"✓"');
  await expect(ribbon).toHaveAttribute('aria-valuetext', '已答 2 / 26 题');
});

test.describe('touch edition cards', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('tapping the card face opens the selected edition without hover', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/yunqi/constitution');
    const male = page.getByRole('radio', { name: '男性量表', exact: true });
    const box = await male.boundingBox();
    expect(box).not.toBeNull();
    expect(box.height).toBeCloseTo(156, 0);
    await expect(male.locator('.constitution-edition-title')).toHaveCSS('font-size', '30px');
    await page.mouse.move(box.x + box.width * .8, box.y + box.height * .2);
    await expect(male.locator('.constitution-edition-foreground')).toHaveCSS('transform', 'none');
    await page.addStyleTag({ content: ':root { --type-body-size: 28px; --type-display-lg-size: 60px; }' });
    await expect(male.locator('.constitution-edition-title')).toHaveCSS('font-size', '60px');
    const enlarged = await male.evaluate(card => {
      const button = card.getBoundingClientRect();
      const action = card.querySelector('.constitution-edition-action').getBoundingClientRect();
      return { height: button.height, inside: action.right <= button.right && action.bottom <= button.bottom };
    });
    expect(enlarged.height).toBeGreaterThan(box.height);
    expect(enlarged.inside).toBe(true);
    await male.tap();
    await expect(page.getByText('男性版', { exact: true })).toBeVisible();
    await expect(page.locator('.constitution-question-title')).toBeFocused();
    const choices = page.locator('.constitution-answer-options').getByRole('radio');
    await choices.nth(1).tap();
    await expect(page.locator('.constitution-question-number')).toHaveText('第 2 / 26 题');
    await choices.nth(3).tap();
    await expect(page.locator('.constitution-question-number')).toHaveText('第 3 / 26 题');
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '2');
    await page.getByRole('button', { name: '上一题' }).tap();
    await expect(choices.nth(3)).toBeChecked();
  });
});

async function activate(page, target, input, key = 'Enter') {
  if (input === 'mouse') await target.click();
  else { await target.focus(); await page.keyboard.press(key); }
}

async function observeResult(page) {
  await page.evaluate(() => {
    window.resultShiftObserver?.disconnect();
    window.resultEntryObserver?.disconnect();
    window.resultShifts = [];
    window.resultReveal = undefined;
    window.resultPaintBoundary = Number.POSITIVE_INFINITY;
    window.resultShiftObserver = new PerformanceObserver(list => {
      window.resultShifts.push(...list.getEntries().map(entry => ({ value: entry.value, start: entry.startTime, recentInput: entry.hadRecentInput })));
    });
    window.resultShiftObserver.observe({ type: 'layout-shift' });
    window.resultEntryObserver = new MutationObserver(() => {
      const result = [...document.querySelectorAll('.constitution-result-view')].find(view => !view.closest('[hidden], [inert]'));
      if (!result || window.resultReveal) return;
      // Force initial style resolution while the submit-only marker is live.
      result.getBoundingClientRect();
      window.resultReveal = {
        revealing: result.dataset.reveal === 'true',
        animations: result.getAnimations({ subtree: true }).map(animation => ({
          target: animation.effect.target.className,
          duration: Number(animation.effect.getTiming().duration),
          delay: animation.effect.getTiming().delay,
          end: Number(animation.effect.getComputedTiming().endTime),
          frames: animation.effect.getKeyframes(),
        })),
        guides: [...result.querySelectorAll('.constitution-chart-guide')].map(guide => ({ transform: getComputedStyle(guide).transform, animations: guide.getAnimations().length })),
        labels: [...result.querySelectorAll('.constitution-bar-label')].map(label => label.textContent),
      };
      // The scoring response replaces the pending view and its shell header.
      // Keep those commit entries in the artifact; measure reveal stability
      // after its first paint, before the 60ms bar sequence begins. Do not
      // exclude recent-input entries from the animation's own shift sum.
      // Use the callback's own clock, not the rAF frame timestamp: on a loaded
      // runner that vsync time can predate the commit frame's layout, which
      // would misfile the commit's own shift as post-paint.
      requestAnimationFrame(() => requestAnimationFrame(() => { window.resultPaintBoundary = performance.now(); }));
    });
    window.resultEntryObserver.observe(document.querySelector('main'), { childList: true, subtree: true, attributes: true });
  });
}

async function expectReveal(page, motionMode, testInfo, name, assessment, firstReport = true) {
  await waitForAnimations(page);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const sample = await page.evaluate(() => {
    window.resultShiftObserver.disconnect();
    window.resultEntryObserver.disconnect();
    return { reveal: window.resultReveal, shifts: window.resultShifts, paintBoundary: window.resultPaintBoundary };
  });
  await testInfo.attach(name, { body: JSON.stringify(sample), contentType: 'application/json' });
  expect(Number.isFinite(sample.paintBoundary)).toBe(true);
  expect(sample.shifts.filter(shift => shift.start >= sample.paintBoundary).reduce((total, shift) => total + shift.value, 0), 'No layout shift after result entry paint, including input-associated shifts').toBe(0);
  expect(sample.reveal.labels).toEqual(chartDimensions(assessment).map(type => type.name.replace(/质$/, '')));
  expect(sample.reveal.guides).toEqual(Array(2).fill({ transform: 'none', animations: 0 }));
  expect(sample.reveal.revealing).toBe(firstReport);
  const animations = sample.reveal.animations;
  if (!firstReport) {
    expect(animations.filter(track => /constitution-(decision|bar-fill|bar-score|reference-card|result-view)/.test(track.target))).toEqual([]);
    return;
  }
  expect(Math.max(0, ...animations.map(animation => animation.end))).toBeLessThanOrEqual(motionMode === 'full' ? 400 : motionMode === 'off' ? 0 : 120);
  if (motionMode === 'full') {
    const bars = animations.filter(animation => animation.target === 'constitution-bar-fill');
    // WAAPI converts CSS seconds to milliseconds (e.g. 150.00000000000003).
    expect(bars.map(bar => Math.round(bar.delay))).toEqual(Array.from({ length: 9 }, (_, index) => 60 + index * 20));
    expect(bars.map(bar => bar.duration)).toEqual(Array(9).fill(180));
    expect(bars.at(-1).end).toBe(400);
    expect(bars.every(bar => bar.frames.some(frame => frame.transform === 'scaleX(0)'))).toBe(true);
    expect(bars.every(bar => bar.frames.every(frame => !('width' in frame)))).toBe(true);
    expect(animations.filter(animation => animation.target === 'constitution-bar-score num').map(animation => animation.delay)).toEqual(bars.map(bar => bar.delay));
    expect(animations.filter(animation => animation.target === 'constitution-bar-score num').map(animation => animation.duration)).toEqual(Array(9).fill(180));
    expect(animations.find(animation => animation.target.includes('constitution-decision'))).toMatchObject({ delay: 0, duration: 180 });
    expect(animations.find(animation => animation.target.includes('constitution-reference-card'))).toMatchObject({ delay: 240, duration: 120 });
  } else if (motionMode === 'off') expect(animations).toEqual([]);
  else {
    expect(animations).toHaveLength(1);
    expect(animations[0]).toMatchObject({ target: 'constitution-result-view', duration: 120, delay: 0 });
    expect(animations[0].frames.every(frame => !('transform' in frame))).toBe(true);
  }
}

for (const input of ['keyboard', 'mouse']) for (const embedded of [false, true]) {
  test(`M1-c F/G/H/I ${input} ${embedded ? 'embedded' : 'standalone'} preserves answers, focus and memory-only results`, async ({ page, motionMode, diagnostics }, testInfo) => {
    await loadCurrent(page);
    const tab = embedded ? '先天对照' : '体质量表';
    const path = embedded ? '/yunqi/birth' : '/yunqi/constitution';
    await activate(page, page.getByRole('link', { name: tab, exact: true }), input);
    await expect(page).toHaveURL(new RegExp(`${path}(?:\\?motion=off)?$`));
    if (embedded) {
      await fillBirthDate(page, '1990-05-12');
      const response = page.waitForResponse(item => item.url().endsWith('/learning/birth-comparison'));
      await activate(page, page.getByRole('button', { name: '确认并对照', exact: true }), input);
      await expectBirthComparison(page, (await (await response).json()).data);
      await activate(page, page.getByRole('button', { name: '开始体质测评', exact: true }), input);
    }
    const scope = page.locator(embedded ? '.birth-session' : '.constitution-page');
    const form = scope.getByRole('form', { name: '中医体质量表', exact: true });
    await expect(scope.getByRole('form')).toBeVisible();
    const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
    await activate(page, scope.getByRole('radio', { name: '男性量表', exact: true }), input, 'Space');
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', expectedMotionLevel(motionMode));
    let score;
    for (let number = 1; number <= 26; number += 1) {
      await expect(form.locator('.constitution-position')).toHaveAttribute('aria-label', new RegExp(`当前第 ${number} 题`));
      if (number === 2) {
        if (input === 'keyboard') await page.keyboard.press('ArrowLeft');
        else await scope.getByRole('button', { name: '上一题', exact: true }).click();
        await expect(scope.locator('.constitution-question-screen')).toHaveAttribute('data-direction', 'backward');
        await expect(scope.getByRole('radio', { name: '1 没有（根本不）', exact: true })).toBeChecked();
        if (input === 'keyboard') await page.keyboard.press('1');
        else await scope.getByRole('radio', { name: '1 没有（根本不）', exact: true }).click();
        await expect(form.locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
      }
      if (number === 3) {
        await activate(page, page.getByRole('link', { name: '当下运气', exact: true }), input);
        await expect(page).toHaveURL(/\/yunqi\/current(?:\?motion=off)?$/);
        await expect(page).toHaveTitle('当下运气 · 运气通');
        await expect(page.getByRole('button', { name: '结束并销毁', exact: true })).toHaveCount(0);
        await activate(page, page.getByRole('link', { name: '体质量表', exact: true }), input);
        await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
        await expect(form.locator('.constitution-position')).toHaveText('已答 2 / 26');
        if (input === 'keyboard') await expect(scope.locator('[data-resume-question]')).toBeFocused();
      }
      if (number === 26) {
        await observeResult(page);
        score = page.waitForResponse(response => response.url().endsWith('/constitution/assess'));
      }
      const value = (number - 1) % 5 + 1;
      if (input === 'keyboard') await page.keyboard.press(String(value));
      else await scope.getByRole('radio', { name: new RegExp(`^${value} `) }).click();
    }
    const actions = page.locator('.panel-shell__actions');
    const firstScore = await score;
    const assessment = (await firstScore.json()).data;
    const result = await expectConstitutionResults(page, assessment, scope);
    await expect(scope.locator('.constitution-decision h4')).toBeFocused();
    await expectReveal(page, motionMode, testInfo, 'first-submit-reveal', assessment);
    await expectMotionDurations(page, testInfo, 'M1-c-result-durations');
    const finalAnswer = (26 - 1) % 5 + 1;
    await openConstitutionAnswerEdit(page, 26, input === 'keyboard');
    await expect(scope.locator('.constitution-question-title')).toBeFocused();
    await expect(form.locator('.constitution-question-number')).toHaveText('第 26 / 26 题');
    await expect(scope.getByRole('radio', { name: new RegExp(`^${finalAnswer} `) })).toBeChecked();
    const revisedValue = finalAnswer % 5 + 1;
    if (input === 'keyboard') await page.keyboard.press(String(revisedValue));
    else await scope.getByRole('radio', { name: new RegExp(`^${revisedValue} `) }).click();
    await observeResult(page);
    const secondScore = page.waitForResponse(response => response.url().endsWith('/constitution/assess'));
    await activate(page, actions.getByRole('button', { name: '保存并重新计分', exact: true }), input);
    const revised = await secondScore;
    const originalBody = firstScore.request().postDataJSON();
    const lastId = Object.keys(originalBody.answers).at(-1);
    expect(revised.request().postDataJSON()).toEqual({ ...originalBody, answers: { ...originalBody.answers, [lastId]: revisedValue } });
    expect(revised.status()).toBe(200);
    const revisedAssessment = (await revised.json()).data;
    await expect(result).toBeVisible();
    await expectReveal(page, motionMode, testInfo, 'corrected-report', revisedAssessment, false);
    // Native history and the visible result tabs both retain the scored session.
    await page.goBack();
    await expect(page).toHaveURL(/\/yunqi\/current(?:\?motion=off)?$/);
    await expect(page.getByRole('region', { name: '体质测评结果', exact: true })).toHaveCount(0);
    await activate(page, page.getByRole('link', { name: '体质量表', exact: true }), input);
    await expect(page).toHaveURL(/\/yunqi\/constitution(?:\?motion=off)?$/);
    await expect(page).toHaveTitle('体质测评结果 · 运气通');
    await expect(result).toBeVisible();
    await expect(result).toHaveAttribute('data-reveal', 'false');
    const tabs = page.getByRole('navigation', { name: '工作台导航' });
    const destination = input === 'mouse' ? '先天对照' : '当下运气';
    await activate(page, tabs.getByRole('link', { name: destination, exact: true }), input);
    await expect(tabs.getByRole('link', { name: destination, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(result).toBeHidden();
    await activate(page, tabs.getByRole('link', { name: '体质量表', exact: true }), input);
    await expect(result).toBeVisible();
    await expect(result).toHaveAttribute('data-reveal', 'false');
    await expect(result.locator('.constitution-bar-score')).toHaveText(chartDimensions(revisedAssessment).map(row => row.score.toFixed(1)));
    expect(diagnostics.requests.filter(request => request.url.endsWith('/constitution/assess'))).toHaveLength(2);
    const scan = await scanAccessibility(page);
    expect(scan.violations).toEqual([]);
    if (motionMode === 'off') await screenshot(page, testInfo, `M1-c-${input}-${embedded ? 'embedded' : 'standalone'}-result`);
    await activate(page, actions.getByRole('button', { name: '结束并销毁', exact: true }), input);
    await confirmConstitutionDestruction(page, input === 'keyboard');
    await expect(scope.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
    await expect(page.locator('.constitution-destroy-ghost')).toHaveCount(0);
    await expect(scope.getByRole('region', { name: '体质测评结果', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }))).toEqual(storage);
    expect(new URL(page.url()).pathname).toBe('/yunqi/constitution');
    expectNoPersonalDataInUrl(page, motionMode);
    expect(new URL(page.url()).hash).toBe('');
    await expectMotionDurations(page, testInfo, 'M1-c-destroy-durations');
    expect((await scanAccessibility(page)).violations).toEqual([]);
  });
}

test('retrying the full questionnaire reveals its first successful report', async ({ page, motionMode, diagnostics }, testInfo) => {
  await page.goto('/yunqi/constitution');
  await answerConstitution(page, page, { stopBeforeLast: true });
  const path = '/api/v1/constitution/assess';
  const isScore = response => new URL(response.url()).pathname === path;
  diagnostics.allowHttpFailure(path, 503);
  await page.route('**' + path, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }), { times: 1 });
  const [failed] = await Promise.all([page.waitForResponse(isScore), page.keyboard.press('3')]);
  expect(failed.status()).toBe(503);
  await expect(page.getByRole('alert')).toContainText('测评暂未完成');
  await expect(page.getByRole('region', { name: '体质测评结果', exact: true })).toHaveCount(0);
  await expect(page.locator('.constitution-position:visible')).toHaveText('已答 26 / 26');
  await observeResult(page);
  const [retry] = await Promise.all([page.waitForResponse(isScore), page.getByRole('button', { name: '重新计分', exact: true }).click()]);
  expect(retry.status()).toBe(200);
  expect(retry.request().postDataJSON()).toEqual(failed.request().postDataJSON());
  const assessment = (await retry.json()).data;
  await expectConstitutionResults(page, assessment);
  await expectReveal(page, motionMode, testInfo, 'first-success-after-retry', assessment);
  expect(diagnostics.requests.filter(request => new URL(request.url).pathname === path)).toHaveLength(2);
});

test('answer confirmation blocks repeats and switches hover only after real pointer movement', async ({ page, motionMode }, testInfo) => {
  await page.clock.install();
  await page.goto('/yunqi/constitution');
  if (motionMode === 'off') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  const form = page.getByRole('form', { name: '中医体质量表' });
  const group = form.locator('.constitution-answer-options');
  const hovered = group.locator('[data-pointer-hovered]');
  const backdrop = group.locator('.constitution-answer-backdrop');
  const number = form.locator('.constitution-question-number');
  const title = form.locator('.constitution-question-title');
  const third = group.getByRole('radio', { name: '3 有时（有些）', exact: true });
  const fifth = group.getByRole('radio', { name: '5 总是（非常）', exact: true });
  const thirdFace = third.locator('.ds-scale-option__face');
  const fifthFace = fifth.locator('.ds-scale-option__face');
  const full = expectedMotionLevel(motionMode) === 'full';
  await expect(number).toHaveText('第 1 / 26 题');
  await fifth.scrollIntoViewIfNeeded();
  await waitForAnimations(page);

  const center = async option => {
    const box = await option.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const frames = (locator, properties, timestamps) => locator.evaluate((node, args) => {
    getComputedStyle(node).transform;
    const tracks = node.getAnimations().filter(animation => {
      if (animation.transitionProperty) return args.properties.includes(animation.transitionProperty);
      const frame = animation.effect.getKeyframes()[0];
      return args.properties.every(property => property in frame);
    });
    if (tracks.length === 0) throw new Error(`Missing motion for ${args.properties.join(', ')}`);
    for (const track of tracks) track.pause();
    const frames = args.timestamps.map(time => {
      for (const track of tracks) track.currentTime = time;
      const style = getComputedStyle(node);
      return { y: style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m42, opacity: Number(style.opacity) };
    });
    const durations = tracks.map(track => track.effect.getTiming().duration);
    for (const track of tracks) track.finish();
    return { durations, frames };
  }, { properties, timestamps });
  const point = await center(third);
  await page.mouse.move(point.x, point.y);
  await expect(hovered).toHaveText(/有时/);
  await expect(third).toHaveCSS('transform', 'none');
  await expect(thirdFace).toHaveCSS('transform', full ? 'matrix(1, 0, 0, 1, 0, -1.5)' : 'none');
  await expect(thirdFace).toHaveCSS('transition-duration', full ? '0.56s, 0.56s, 0.504s, 0.504s, 0.56s' : '0s');
  await expect(fifthFace).toHaveCSS('opacity', '0.65');
  await waitForAnimations(page);

  const thirdBounds = await third.boundingBox();
  const fourthBounds = await group.getByRole('radio', { name: '4 经常（相当）', exact: true }).boundingBox();
  await page.mouse.move(point.x, (thirdBounds.y + thirdBounds.height + fourthBounds.y) / 2);
  await expect(hovered).toHaveText(/有时/);
  const origin = await third.evaluate(node => node.offsetTop);
  const destination = await fifth.evaluate(node => node.offsetTop);
  const nextPoint = await center(fifth);
  await page.mouse.move(nextPoint.x, nextPoint.y);
  await expect(hovered).toHaveText(/总是/);
  const dots = fifth.locator('.ds-scale-option__degree > [data-filled="true"]');
  if (full) {
    const travel = await frames(backdrop, ['transform'], [0, 336, 672]);
    expect(travel.durations).toHaveLength(1);
    expect(travel.durations[0]).toBeCloseTo(672, 3);
    const [start, middle, end] = travel.frames.map(frame => frame.y);
    expect(start).toBeCloseTo(origin, 1);
    expect(middle).toBeGreaterThan(origin + (destination - origin) * .8);
    expect(middle).toBeLessThan(destination);
    expect(end).toBeCloseTo(destination, 1);
    const ripple = await dots.evaluateAll(nodes => nodes.map(node => {
      const motion = node.getAnimations().find(animation => animation.animationName === 'constitution-dot-hover');
      const { duration, delay } = motion.effect.getTiming();
      const peak = motion.effect.getKeyframes()[1];
      return { duration, delay, offset: peak.offset, scale: new DOMMatrixReadOnly(peak.transform).a };
    }));
    expect(ripple).toHaveLength(5);
    for (const [index, pulse] of ripple.entries()) {
      expect(pulse.duration).toBeCloseTo(896, 3);
      expect(pulse.delay).toBeCloseTo(index * 56, 3);
      expect(pulse.offset).toBe(.45);
      expect(pulse.scale).toBeCloseTo(1.18, 3);
    }
    await testInfo.attach('reference-hover-frames', { body: JSON.stringify({ origin, destination, ...travel, ripple }), contentType: 'application/json' });
  } else await expect(dots.first()).toHaveCSS('animation-name', 'none');
  await expectMotionDurations(page, testInfo, 'slow-answer-hover');
  await page.screenshot({ clip: await group.boundingBox(), path: testInfo.outputPath('answer-hover.png') });
  await page.mouse.move(point.x, point.y);
  await expect(hovered).toHaveText(/有时/);

  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.mouse.click(point.x, point.y);
  await expect(group).toHaveAttribute('aria-disabled', 'true');
  await expect(third).toBeChecked();
  await expect(third).toBeFocused();
  await expect(hovered).toHaveCount(0);
  const locked = await center(fifth);
  await page.mouse.click(locked.x, locked.y);
  await page.keyboard.press('5');
  await expect(third).toBeChecked();
  await expect(third).toBeFocused();
  await expect(fifth).not.toBeChecked();
  await expect(third).toHaveCSS('transform', 'none');
  await expect(thirdFace).toHaveCSS('transform', full ? 'matrix(0.985, 0, 0, 0.985, 0, 0)' : 'none');
  await expect(thirdFace).toHaveCSS('background-color', 'rgb(42, 84, 70)');
  await expect(fifthFace).toHaveCSS('opacity', '0.42');
  await expect(backdrop).toHaveCSS('opacity', '0');
  await expect(third.locator('[data-filled="true"]').first()).toHaveCSS('animation-name', 'none');
  await page.screenshot({ clip: await group.boundingBox(), path: testInfo.outputPath('answer-confirmation.png') });

  await page.clock.runFor(ANSWER_HOLD_MS - 1);
  await expect(number).toHaveText('第 1 / 26 题');
  await page.clock.runFor(1);
  await expect(number).toHaveText('第 2 / 26 题');
  await expect(title).toHaveCSS('opacity', '1');
  for (const node of [title, number]) expect(await node.evaluate(el => el.getAnimations().length)).toBe(0);
  await expect(backdrop).toHaveCount(0);
  await expect(group).not.toHaveAttribute('aria-disabled');
  await expect(hovered).toHaveCount(0);
  await expect(fifthFace).toHaveCSS('opacity', '1');
  await page.mouse.move(locked.x + 2, locked.y);
  await expect(hovered).toHaveCount(0);
  await page.mouse.move(locked.x + 4, locked.y);
  await expect(hovered).toHaveText(/总是/);

  await expect(thirdFace).toHaveCSS('opacity', '1');
  await expect(fifthFace).toHaveCSS('transform', 'none');
  await expect(fifthFace).toHaveCSS('transition-duration', motionMode === 'off' ? '0s' : '0.12s, 0.12s');
  await expect(dots.last()).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('3');
  await expect(third).toBeChecked();
  expect(await third.locator('.ds-scale-option__key').evaluate(node => getComputedStyle(node, '::after').content)).toBe('"✓"');
  const mutedInk = await form.locator('.constitution-sex-summary').evaluate(node => getComputedStyle(node).color);
  await expect(third.locator('.ds-scale-option__degree > [data-filled="false"]').first()).toHaveCSS('border-top-color', mutedInk);
  await expect(fifthFace).toHaveCSS('opacity', '1');
  await expect(form.locator('.constitution-position')).toHaveText('已答 2 / 26');
  await page.keyboard.press('ArrowLeft');
  await expect(number).toHaveText('第 1 / 26 题');
  if (full) {
    const entrance = await frames(title, ['opacity', 'transform'], [0, 364, 728]);
    expect(entrance.durations).toEqual([728]);
    const [start, middle, end] = entrance.frames;
    expect(start).toEqual({ y: 7, opacity: 0 });
    expect(middle.y).toBeGreaterThan(0);
    expect(middle.y).toBeLessThan(1.4);
    expect(middle.opacity).toBeGreaterThan(.8);
    expect(end).toEqual({ y: 0, opacity: 1 });
    expect((await frames(number, ['opacity', 'transform'], [0, 728])).frames).toEqual([start, end]);
    await testInfo.attach('reference-question-frames', { body: JSON.stringify(entrance), contentType: 'application/json' });
  } else await expect(title).toHaveCSS('transform', 'none');
  await expect(third).toBeChecked();
  await expect(hovered).toHaveCount(0);
  await expect(fifthFace).toHaveCSS('transform', 'none');
  await page.mouse.move(locked.x + 6, locked.y);
  await expect(hovered).toHaveCount(0);
  await page.mouse.move(locked.x + 8, locked.y);
  await expect(hovered).toHaveText(/总是/);

  await page.clock.resume();
  await page.getByRole('link', { name: '当下运气', exact: true }).click();
  await expect(form).toBeHidden();
  await page.getByRole('link', { name: '体质量表', exact: true }).click();
  await expect(number).toHaveText('第 1 / 26 题');
  await expect(hovered).toHaveCount(0);
  expect(await title.evaluate(node => node.getAnimations().length)).toBe(0);
});

test('destroy confirmation can be cancelled during the reveal and with focus outside the action row', async ({ page, motionMode }) => {
  await page.goto('/yunqi/constitution');
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  await expect(page.locator('.constitution-question-title')).toBeFocused();
  await page.keyboard.press('3');
  await expect(page.getByText(/^第 2 \/ \d+ 题$/)).toBeVisible();
  await waitForAnimations(page);

  const trigger = page.getByRole('button', { name: '结束并销毁', exact: true });
  const confirmation = page.getByRole('group', { name: '销毁本次答卷与结果？', exact: true });
  const full = motionMode === 'full';
  if (full) await page.evaluate(() => {
    // Give trusted pointer input time to reach the same intermediate spring pose.
    const now = performance.now.bind(performance);
    const frame = window.requestAnimationFrame.bind(window);
    const origin = now();
    const slowTime = time => origin + (time - origin) * .25;
    performance.now = () => slowTime(now());
    window.requestAnimationFrame = callback => frame(time => callback(slowTime(time)));
  });
  const cancel = confirmation.getByRole('button', { name: '取消', exact: true });
  // Start observing before sending the trusted key. On a busy workstation the
  // focus assertion can otherwise finish after the intermediate pose has passed.
  const [point] = await Promise.all([
    full && page.waitForFunction(() => {
      const cancel = document.querySelector('.constitution-actions[data-destroy-revealing] .constitution-actions__state--confirm .ds-button--text');
      if (!cancel || Number(getComputedStyle(cancel).opacity) < .05) return false;
      const { x, y, width, height } = cancel.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }, undefined, { polling: 'raf' }).then(handle => handle.jsonValue()),
    trigger.press('Enter').then(() => expect(cancel).toBeFocused()),
  ]);
  if (full) {
    await page.mouse.click(point.x, point.y);
  } else {
    await cancel.click();
  }
  await expect(confirmation).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.press('Enter');
  await expect(cancel).toBeFocused();
  const main = page.getByRole('main');
  await main.focus();
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('img', { name: /已答 1 \/ 26/ })).toBeVisible();
});

test('M1-c off meets the answer hold and reverses, edits and destroys without animation events', async ({ page }, testInfo) => {
  await page.goto('/yunqi/constitution?motion=off');
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  const budgets = { answer: ANSWER_HOLD_MS + 50, previous: 290, edit: 290, destroy: 290 };
  const samples = {};
  async function timed(trigger) {
    const elapsed = await page.evaluate(({ trigger, deadline }) => new Promise((resolve, reject) => {
      const before = document.querySelector('.constitution-question-title')?.textContent;
      const started = performance.now();
      const done = () => trigger === 'destroy'
        ? document.querySelector('.constitution-sex button') !== null
        : document.querySelector('.constitution-question-title')?.textContent !== before;
      const observer = new MutationObserver(() => {
        if (!done()) return;
        observer.disconnect(); clearTimeout(timer); resolve(performance.now() - started);
      });
      observer.observe(document.querySelector('main'), { subtree: true, childList: true, attributes: true, characterData: true });
      // Generous watchdog only: the budget is asserted on the median below.
      const timer = setTimeout(() => { observer.disconnect(); reject(new Error(`${trigger} did not complete within ${deadline}ms`)); }, deadline);
      // Real key presses are cancelable; the handled key's preventDefault()
      // must stop later listeners exactly as it does for a user.
      const key = { key: trigger === 'answer' ? '1' : 'Backspace', bubbles: true, cancelable: true };
      if (trigger === 'answer' || trigger === 'previous') document.querySelector('.constitution-question-title').dispatchEvent(new KeyboardEvent('keydown', key));
      else if (trigger === 'edit') document.querySelector('.constitution-answer-list li:last-child button').click();
      else document.querySelector('[data-confirm-destroy]').click();
    }), { trigger, deadline: 2000 });
    (samples[trigger] ??= []).push(elapsed);
  }
  // Each action is sampled three times. The longer answer hold does not extend
  // the existing limits for navigation and destruction.
  function expectMedian(trigger) {
    const sorted = [...samples[trigger]].sort((left, right) => left - right);
    expect(sorted, `${trigger} samples`).toHaveLength(3);
    expect(sorted[1], `${trigger} median of ${sorted.map(value => Math.round(value)).join(', ')}ms`).toBeLessThanOrEqual(budgets[trigger]);
  }
  const position = page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position');
  for (let number = 1; number <= 3; number += 1) {
    await expect(position).toHaveAttribute('aria-label', new RegExp(`当前第 ${number} 题`));
    await timed('answer');
  }
  for (let number = 4; number >= 2; number -= 1) {
    await expect(position).toHaveAttribute('aria-label', new RegExp(`当前第 ${number} 题`));
    await timed('previous');
  }
  for (let number = 1; number <= 26; number += 1) {
    await expect(position).toHaveAttribute('aria-label', new RegExp(`当前第 ${number} 题`));
    await page.keyboard.press('1');
  }
  const result = page.getByRole('region', { name: '体质测评结果', exact: true });
  await expect(result).toBeVisible();
  for (let round = 0; round < 3; round += 1) {
    await page.getByRole('button', { name: '核对作答', exact: true }).click();
    await expect(page.getByRole('list', { name: '已作答题目', exact: true })).toBeVisible();
    await timed('edit');
    await expect(page.locator('.constitution-question-number')).toHaveText('第 26 / 26 题');
    if (round < 2) {
      await page.keyboard.press(round === 0 ? '2' : '1');
      await page.getByRole('button', { name: '保存并重新计分', exact: true }).click();
    } else await page.getByRole('button', { name: '取消修改', exact: true }).click();
    await expect(result).toBeVisible();
  }
  for (let round = 0; round < 3; round += 1) {
    if (round > 0) {
      await page.getByRole('radio', { name: '男性量表', exact: true }).click();
      await expect(position).toHaveAttribute('aria-label', /当前第 1 题/);
      await page.keyboard.press('1');
      await expect(position).toHaveAttribute('aria-label', /当前第 2 题/);
    }
    await page.getByRole('button', { name: '结束并销毁', exact: true }).click();
    await timed('destroy');
    await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeFocused();
  }
  await testInfo.attach('M1-c-off-timing-samples', { body: JSON.stringify({ budgets, samples }), contentType: 'application/json' });
  for (const trigger of ['answer', 'previous', 'edit', 'destroy']) expectMedian(trigger);
  await expectMotionDurations(page);
});

test('M1-c selection is immediate, confirmation stops hover pulses and editable shortcuts stay local', async ({ page, motionMode }, testInfo) => {
  await page.goto('/yunqi/constitution');
  await page.evaluate(() => {
    const main = document.querySelector('main');
    const observer = new MutationObserver(() => {
      if (!main.querySelector('.constitution-question-title')) return;
      observer.disconnect();
      const entrance = main.getAnimations().find(animation => animation.animationName === 'workbench-slide-in');
      if (entrance) {
        entrance.pause();
        entrance.currentTime = 80;
      }
      window.firstQuestionSlide = { active: Boolean(entrance), opacity: Number(getComputedStyle(main).opacity) };
    });
    observer.observe(main, { childList: true, subtree: true });
  });
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();
  // The edition commits in the native transition callback. Exercise the first
  // live question as soon as it exists, while preserving the immediate check.
  await expect(page.locator('.constitution-question-title')).toBeVisible();
  const entrance = await page.evaluate(() => window.firstQuestionSlide);
  expect(entrance.active).toBe(motionMode === 'full');
  if (entrance.active) expect(entrance.opacity).toBeLessThan(1);
  const immediate = await page.evaluate(async () => {
    document.querySelector('.constitution-question-title').dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true }));
    await new Promise(resolve => queueMicrotask(resolve));
    const option = document.querySelector('.ds-scale-option[aria-checked="true"]');
    return { checked: option?.dataset.shortcut, dots: [...option.querySelectorAll('[data-filled="true"]')].map(dot => {
      const style = getComputedStyle(dot);
      return { animation: style.animationName, transition: style.transitionDuration };
    }) };
  });
  expect(immediate.checked).toBe('5');
  const dotTransition = motionMode === 'full' ? '0.504s, 0.504s' : '0s';
  expect(immediate.dots).toEqual(Array.from({ length: 5 }, () => ({ animation: 'none', transition: dotTransition })));
  await expectMotionDurations(page, testInfo, 'M1-c-dot-durations');
  await expect(page.getByRole('form', { name: '中医体质量表', exact: true }).locator('.constitution-position')).toHaveAttribute('aria-label', /当前第 2 题/);
  await expect(page.getByRole('main')).toHaveCSS('translate', 'none');
  await expect(page.getByRole('main')).toHaveCSS('opacity', '1');
  expect(await page.getByRole('main').evaluate(main => main.getAnimations().some(animation => animation.animationName === 'workbench-slide-in'))).toBe(false);
  const untouched = await page.evaluate(() => {
    const screen = document.querySelector('.constitution-question-screen');
    const input = document.createElement('input'); screen.append(input); input.focus();
    const keys = ['ArrowLeft', 'Backspace', '3'];
    const defaults = keys.map(key => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    input.remove();
    document.querySelector('.constitution-question-title').focus();
    return { defaults, position: document.querySelector('.constitution-position').getAttribute('aria-label') };
  });
  expect(untouched.defaults).toEqual([true, true, true]);
  expect(untouched.position).toMatch(/当前第 2 题/);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: '5 总是（非常）', exact: true })).toBeChecked();
  await expect(page.locator('.constitution-question-title')).toHaveCSS('outline-style', 'none');
});
