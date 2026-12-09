import { test, expect, scanAccessibility, waitForAnimations } from './fixtures.mjs';
import { answerConstitution, confirmConstitutionDestruction, expectCopyInResultRow } from './constitution-helpers.mjs';

// Hand-derived vectors in the published questionnaire's applicable male order.
// These are engineering fixtures, not patients or expert-validated cases.
// Energy=5 and all other answers=1: balanced=100, every biased scale=0.
const balancedAnswers = [5, ...Array(25).fill(1)];
const balancedText = '中医体质测评（GB/T 46939-2025）提示：平和质。';
// Qi/yang deficiency: (12-3)/12*100=75, tied; blood stasis: (9-3)/12*100=50.
// Yin deficiency, phlegm dampness, qi stagnation: (7-3)/12*100=33 1/3 each.
// Balanced is 62.5 but cannot be yes/basically with any biased scale >=40.
const mixedAnswers = [5, 4, 1, 4, 4, 4, 4, 4, 3, 2, 2, 3, 2, 2, 1, 1, 1, 3, 3, 3, 3, 3, 1, 1, 1, 1];
const mixedText = '中医体质测评（GB/T 46939-2025）提示：气虚质、阳虚质、血瘀质（兼夹）；有阴虚质、痰湿质、气郁质倾向。';
const copyLabel = '复制体质测评结果';
const copiedLabel = '已复制，可粘贴到病历';
const failedLabel = '未能复制，请手动复制';

async function score(page, answers) {
  const request = await answerConstitution(page, page, { values: answers });
  expect(Object.keys(request.postDataJSON().answers)).toHaveLength(26);
  const response = await request.response();
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  const result = page.getByRole('region', { name: '体质测评结果', exact: true });
  await expect(result).toBeVisible();
  await waitForAnimations(page);
  return { result, assessment: data, copy: result.locator('.ds-copy'), button: result.getByRole('button', { name: copyLabel, exact: true }) };
}

// Only the clipboard boundary is doubled. Questionnaire and assessment requests
// use the owned, real Service. Per-page capture avoids OS clipboard races with
// the normal two-worker CI matrix; native paste is verified separately below.
async function captureClipboardWrites(page, { fail = false } = {}) {
  await page.evaluate(fail => {
    window.constitutionCopyWrites = [];
    window.constitutionCopyFallbacks = [];
    window.constitutionCopyFails = fail;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => {
        window.constitutionCopyWrites.push(text);
        if (window.constitutionCopyFails) throw new DOMException('Test clipboard denial', 'NotAllowedError');
      },
    } });
    // Failure must cover both paths: rejecting writeText alone can legitimately
    // succeed through the selection fallback and is not a copy failure oracle.
    Object.defineProperty(document, 'execCommand', { configurable: true, value: command => {
      window.constitutionCopyFallbacks.push({ command, text: document.activeElement?.value });
      return false;
    } });
  }, fail);
}

function surfaceStyle(tooltip) {
  return tooltip.evaluate(element => {
    const style = getComputedStyle(element);
    return Object.fromEntries(['backgroundColor', 'color', 'borderTopLeftRadius', 'boxShadow', 'fontSize', 'lineHeight']
      .map(property => [property, style[property]]));
  });
}

async function expectInsideViewport(locator) {
  await expect(locator).toBeInViewport({ ratio: 1 });
  const box = await locator.boundingBox();
  const viewport = locator.page().viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

async function expectNativePaste(page, expected) {
  const pasteTarget = page.getByRole('textbox', { name: '浏览器剪贴板验收', exact: true });
  try {
    await page.evaluate(() => {
      const field = document.createElement('textarea');
      field.setAttribute('aria-label', '浏览器剪贴板验收');
      Object.assign(field.style, { position: 'fixed', inset: '0', width: '300px', height: '100px', zIndex: '10000' });
      document.body.append(field);
      field.focus();
    });
    // Independent native paste, not a readText stub or the component's value.
    await page.keyboard.press('ControlOrMeta+V');
    await expect(pasteTarget).toHaveValue(expected);
  } finally {
    await pasteTarget.evaluate(element => element.remove());
  }
}

test('copy shares the result row, closes on pointer exit and animates in the selected mode', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/constitution');
  const { copy, button } = await score(page, mixedAnswers);
  await captureClipboardWrites(page);
  const tooltip = copy.getByRole('tooltip');
  const placement = await expectCopyInResultRow(button);
  await page.evaluate(() => {
    window.constitutionCopyHoverTrace = { fades: [], iconTransitions: [] };
    document.addEventListener('animationstart', event => {
      if (!event.target.matches('.ds-copy__tooltip')) return;
      const effect = event.target.getAnimations().find(animation => animation.animationName === event.animationName)?.effect;
      if (effect) window.constitutionCopyHoverTrace.fades.push({ duration: effect.getTiming().duration,
        opacity: effect.getKeyframes().map(frame => Number(frame.opacity)) });
    });
    document.addEventListener('transitionrun', event => {
      if (event.target.matches('.ds-copy__icon > svg > :is(rect, path)')) {
        window.constitutionCopyHoverTrace.iconTransitions.push(`${event.target.localName}:${event.propertyName}`);
      }
    });
  });

  await button.hover();
  await expect(tooltip).toHaveText(copyLabel);
  await expect(tooltip).toHaveCSS('opacity', '1');
  const front = button.locator('svg > rect');
  const back = button.locator('svg > path');
  await expect(front).toHaveCSS('scale', motionMode === 'full' ? '0.88 0.94' : 'none');
  await expect(back).toHaveCSS('translate', motionMode === 'full' ? '-1px -1px' : 'none');
  const motion = await page.evaluate(() => window.constitutionCopyHoverTrace);
  expect(motion.fades).toEqual(motionMode === 'off' ? [] : [{
    duration: motionMode === 'full' ? 180 : 120, opacity: [0, 1],
  }]);
  expect(motion.iconTransitions.sort()).toEqual(motionMode === 'full' ? ['path:translate', 'rect:scale', 'rect:translate'] : []);
  const tooltipBox = await tooltip.boundingBox();
  expect(tooltipBox.y + tooltipBox.height).toBeLessThan((await button.boundingBox()).y);
  await button.click();
  await expect(tooltip).toHaveText(copiedLabel);
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0, { timeout: 1_000 });
  await expect(copy).toHaveAttribute('data-copy-state', 'success');
  await expect(copy.getByRole('status')).toHaveText(copiedLabel);
  await expect(button).toBeFocused();
  await expect(button).not.toHaveAttribute('aria-describedby');
  await testInfo.attach('copy-hover-motion', { contentType: 'application/json', body: JSON.stringify({ placement, ...motion }) });
});

for (const theme of ['light', 'dark']) {
  test(`constitution copy preserves tied matches and every tendency with the dial tooltip in ${theme} at 400x640`, async ({ page, motionMode }, testInfo) => {
    await page.setViewportSize({ width: 400, height: 640 });
    await page.goto('/yunqi/current');
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await waitForAnimations(page);
    await page.locator('.fusion-ring-hit[data-kind="qi"][data-index="2"]').focus();
    const dialTooltip = page.locator('.fusion-dial-tooltip');
    await expect(dialTooltip).toBeVisible();
    const dialSurface = await surfaceStyle(dialTooltip);
    await page.getByRole('link', { name: '体质量表', exact: true }).click();
    const { result, assessment, copy, button } = await score(page, mixedAnswers);
    expect(assessment.matchedTypes).toEqual(['qi_deficiency', 'yang_deficiency', 'blood_stasis']);
    expect(assessment.tendencyTypes).toEqual(['yin_deficiency', 'phlegm_dampness', 'qi_stagnation']);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode);
    await captureClipboardWrites(page);

    await button.hover();
    const tooltip = copy.getByRole('tooltip');
    await expect(tooltip).toHaveText(copyLabel);
    await expect(tooltip).toHaveCSS('opacity', '1');
    expect(await surfaceStyle(tooltip)).toEqual(dialSurface);
    await expectInsideViewport(tooltip);
    await tooltip.hover();
    await expect(tooltip, 'The tooltip remains reachable through the pointer gap').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);

    await page.mouse.move(0, 0);
    await result.getByRole('button', { name: '判定标准', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expect(tooltip).toHaveText(copyLabel);
    expect(await button.getAttribute('aria-describedby')).toBe(await tooltip.getAttribute('id'));
    const before = await button.boundingBox();
    // The approved icon-button target is 32×32 (Button / 2-constraints).
    expect(before.width).toBeGreaterThanOrEqual(32);
    expect(before.height).toBeGreaterThanOrEqual(32);
    await page.evaluate(() => {
      window.constitutionCopyAnimations = [];
      document.addEventListener('animationstart', event => {
        if (!event.target.matches('.ds-copy__icon')) return;
        const effect = event.target.getAnimations().find(animation => animation.animationName === event.animationName)?.effect;
        if (!effect) return;
        window.constitutionCopyAnimations.push({ name: event.animationName, duration: effect.getTiming().duration,
          frames: effect.getKeyframes().map(frame => {
            const matrix = new DOMMatrixReadOnly(frame.transform ?? 'none');
            return { opacity: Number(frame.opacity), matrix: [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f] };
          }),
        });
      });
    });

    await button.press('Enter');
    await expect.poll(() => page.evaluate(() => window.constitutionCopyWrites)).toEqual([mixedText]);
    await expect(copy).toHaveAttribute('data-copy-state', 'success');
    await expect(copy.getByRole('status')).toHaveText(copiedLabel);
    await expect(tooltip).toHaveText(copiedLabel);
    await expectInsideViewport(tooltip);
    if (motionMode !== 'off') {
      await expect.poll(() => page.evaluate(() => window.constitutionCopyAnimations)).toEqual([
        expect.objectContaining({ name: 'copy-feedback', duration: motionMode === 'full' ? 180 : 120 }),
      ]);
      if (motionMode === 'reduced') {
        expect(await page.evaluate(() => window.constitutionCopyAnimations[0].frames)).toEqual([
          { opacity: 0, matrix: [1, 0, 0, 1, 0, 0] },
          { opacity: 1, matrix: [1, 0, 0, 1, 0, 0] },
        ]);
      }
    } else {
      expect(await page.evaluate(() => window.constitutionCopyAnimations)).toEqual([]);
    }
    await waitForAnimations(page);
    await expect(tooltip).toHaveText(copiedLabel);
    await testInfo.attach(`copy-success-${theme}-${motionMode}`, { body: await page.screenshot(), contentType: 'image/png' });
    await button.press('Space');
    await expect.poll(() => page.evaluate(() => window.constitutionCopyWrites)).toEqual([mixedText, mixedText]);
    await expect(button).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    await expect(button).toBeFocused();
    await waitForAnimations(page);
    expect(await button.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => window.constitutionCopyFallbacks)).toEqual([]);
    expect((await scanAccessibility(page)).violations).toEqual([]);
    await testInfo.attach(`copy-${theme}-${motionMode}`, { body: await result.screenshot({ animations: 'disabled' }), contentType: 'image/png' });

    // Tabs retain result data but must clear a completed operation's transient
    // feedback. Returning never presents an old success as a fresh copy.
    await button.press('Enter');
    await expect(copy).toHaveAttribute('data-copy-state', 'success');
    await page.getByRole('link', { name: '当下运气', exact: true }).click();
    await page.getByRole('link', { name: '体质量表', exact: true }).click();
    await expect(copy).toHaveAttribute('data-copy-state', 'idle');
    await expect(copy.getByRole('status')).toHaveCount(0);
    await expect(copy.getByRole('textbox')).toHaveCount(0);

    if (theme === 'light' && motionMode === 'full') {
      // A deliberate in-app standard preference outranks system reduce. This
      // runs once in the existing matrix and uses the actual settings control.
      await page.getByRole('link', { name: '当下运气', exact: true }).click();
      const more = page.getByRole('navigation', { name: '更多运气分析', exact: true });
      await more.getByText('动效设置', { exact: true }).click();
      await more.getByRole('radio', { name: '标准', exact: true }).click();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
      await page.getByRole('link', { name: '体质量表', exact: true }).click();
      await expect(copy).toHaveAttribute('data-copy-state', 'idle');
      await waitForAnimations(page);
      await page.evaluate(() => { window.constitutionCopyAnimations = []; });
      await button.hover();
      await page.mouse.down();
      try {
        await expect.poll(() => button.evaluate(element => ({
          buttonScale: new DOMMatrixReadOnly(getComputedStyle(element).transform).a,
          iconTransform: getComputedStyle(element.querySelector('.ds-copy__icon')).transform,
        }))).toEqual({ buttonScale: 0.98, iconTransform: 'none' });
      } finally { await page.mouse.up(); }
      await expect(copy).toHaveAttribute('data-copy-state', 'success');
      await expect.poll(() => page.evaluate(() => window.constitutionCopyAnimations)).toEqual([
        expect.objectContaining({ name: 'copy-feedback', duration: 180 }),
      ]);
      expect(await page.evaluate(() => window.constitutionCopyWrites.at(-1))).toBe(mixedText);
      await testInfo.attach('copy-manual-standard-system-reduce', {
        body: JSON.stringify(await page.evaluate(() => ({ level: document.querySelector('.theme-root').dataset.motion,
          systemReduce: matchMedia('(prefers-reduced-motion: reduce)').matches, animations: window.constitutionCopyAnimations }))),
        contentType: 'application/json',
      });
    }
  });
}

test('constitution copy preserves the balanced conclusion and performs a native clipboard paste in off mode', async ({ page, context, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/constitution');
  const { assessment, copy, button } = await score(page, balancedAnswers);
  expect(assessment.matchedTypes).toEqual(['balanced']);
  expect(assessment.tendencyTypes).toEqual([]);
  await expectCopyInResultRow(button);
  if (motionMode === 'off') {
    // Exactly one matrix member touches the native clipboard. Other new tests
    // only capture writes, so default concurrent workers cannot overwrite this
    // test's text between the actual click and the native paste operation.
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  } else await captureClipboardWrites(page);
  await button.click();
  await expect(copy).toHaveAttribute('data-copy-state', 'success');
  await expect(copy.getByRole('status')).toHaveText(copiedLabel);
  if (motionMode === 'off') {
    await expectNativePaste(page, balancedText);
    // Embedded browsers may rely on the selection fallback. Replace the old
    // clipboard with a sentinel first, so a failed write cannot pass by reading
    // the identical assessment from the first successful native operation.
    await page.evaluate(async () => {
      await navigator.clipboard.writeText('YUNQI clipboard fallback sentinel');
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    });
    await button.click();
    await expect(copy).toHaveAttribute('data-copy-state', 'success');
    await expect(button).toBeFocused();
    await expectNativePaste(page, balancedText);
  } else {
    expect(await page.evaluate(() => window.constitutionCopyWrites)).toEqual([balancedText]);
  }
  await page.getByRole('button', { name: '结束并销毁', exact: true }).click();
  await confirmConstitutionDestruction(page, true);
  await expect(page.getByRole('button', { name: copyLabel, exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '手动复制文本', exact: true })).toHaveCount(0);
});

test('constitution copy reports both clipboard paths failing, keeps all text selectable and retries from the keyboard', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/constitution');
  const { copy, button } = await score(page, mixedAnswers);
  await captureClipboardWrites(page, { fail: true });
  await button.press('Enter');
  await expect(copy).toHaveAttribute('data-copy-state', 'error');
  await expect(copy.getByRole('status')).toHaveText(failedLabel);
  await expect(copy.getByRole('tooltip')).toHaveText(failedLabel);
  await expect(page.getByText(copiedLabel, { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.constitutionCopyWrites)).toEqual([mixedText]);
  expect(await page.evaluate(() => window.constitutionCopyFallbacks)).toEqual([{ command: 'copy', text: mixedText }]);
  await expect(page.locator('textarea[aria-hidden="true"]')).toHaveCount(0);
  const manual = copy.getByRole('textbox', { name: '手动复制文本', exact: true });
  await expect(manual).toHaveValue(mixedText);
  await expect(manual).toHaveAttribute('readonly', '');
  await expect(button).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(manual).toBeFocused();
  expect(await manual.evaluate(element => [element.selectionStart, element.selectionEnd])).toEqual([0, mixedText.length]);
  await expectInsideViewport(manual);
  await testInfo.attach(`copy-manual-${motionMode}`, { body: await page.screenshot(), contentType: 'image/png' });
  await page.keyboard.press('Escape');
  await expect(copy.getByRole('tooltip')).toHaveCount(0);
  await expect(manual).toBeFocused();
  expect((await scanAccessibility(page)).violations).toEqual([]);

  await page.evaluate(() => { window.constitutionCopyFails = false; });
  await page.keyboard.press('Shift+Tab');
  await expect(button).toBeFocused();
  await button.press('Enter');
  await expect(copy).toHaveAttribute('data-copy-state', 'success');
  await expect(copy.getByRole('status')).toHaveText(copiedLabel);
  await expect(manual).toHaveCount(0);
  expect(await page.evaluate(() => window.constitutionCopyWrites)).toEqual([mixedText, mixedText]);
  expect(await page.evaluate(() => window.constitutionCopyFallbacks)).toEqual([{ command: 'copy', text: mixedText }]);
});
