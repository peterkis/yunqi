import { test, expect, loadCurrent, settle, screenshot, scanAccessibility } from './fixtures.mjs';
import { expectNotchInk } from './notch-ink-assertions.mjs';
import { useCalculatedCurrentSnapshot } from './stage-facts-helpers.mjs';
import { expectNotchGeometry } from './consistency-helpers.mjs';
import { observeNotchInterruption } from './notch-interruption-helpers.mjs';

import { samplePixels } from './visual-assertions.mjs';

async function expectContour(page, state) {
  const { x, width, height } = await expectNotchGeometry(page, state);
  const png = await page.screenshot({ omitBackground: true, scale: 'css' });
  // Use mirrored whole pixels outside the body. Row zero is inside both
  // ears, clear of the half-pixel rim. The same columns must be clear below.
  const leftEar = Math.floor(x) - 2;
  const rightEar = Math.ceil(x + width) + 1;
  const colors = await samplePixels(page, png, [
    [x + width / 2, 3], [leftEar, 0], [rightEar, 0],
    [leftEar, 8], [rightEar, 8], [x + 1, height - 1], [x + width - 2, height - 1],
  ]);
  expect(colors.slice(0, 3)).toEqual(Array(3).fill([0, 0, 0, 255]));
  expect(colors.slice(3).map(rgba => rgba[3])).toEqual([0, 0, 0, 0]);
}

// Keep the original painted labels and test the longest supported relation in the same strip.
async function checkPreviewText(page, testInfo) {
  const samples = await page.locator('.yqt-notch__preview').evaluate(preview => {
    const row = preview.querySelector('.yqt-notch__footer');
    const stage = row.querySelector('.yqt-notch__stage');
    const badge = row.querySelector('.yqt-notch__badge');
    const title = preview.querySelector('.yqt-notch__annual strong');
    const pair = preview.querySelector('.yqt-notch__qi-pair');
    const bounds = node => node.getBoundingClientRect();
    const probe = badge.cloneNode(false);
    const separator = stage.querySelector('.yqt-notch__separator');
    badge.replaceWith(probe);
    try {
      return [badge.textContent, '相生 · 相得', '顺 · 君位臣', '不同六气，同五行'].map(label => {
        probe.replaceChildren();
        for (const term of label.split(/\s*·\s*/)) {
          if (probe.childElementCount) probe.append(separator.cloneNode(true));
          const word = document.createElement('span');
          word.textContent = term;
          probe.append(word);
        }
        const nodes = [stage, probe, title, pair, ...pair.querySelectorAll('.yqt-notch__qi')];
        return { label,
          contentsFit: nodes.every(node => node.scrollWidth <= node.clientWidth + 1),
          footerClearance: bounds(probe).left - bounds(stage).right,
          titleClearance: bounds(pair).left - bounds(title).right,
          rightInset: bounds(row).right - bounds(probe).right,
        };
      });
    } finally {
      probe.replaceWith(badge);
    }
  });
  await testInfo.attach('preview-label-clearance', {body: JSON.stringify(samples), contentType: 'application/json'});
  for (const sample of samples) {
    expect(sample.contentsFit, sample.label).toBe(true);
    expect(sample.footerClearance, sample.label).toBeGreaterThanOrEqual(0);
    expect(sample.titleClearance, sample.label).toBeGreaterThanOrEqual(0);
    expect(sample.rightInset, sample.label).toBeGreaterThan(0);
  }
}

async function expectHintFinish(page, mode) {
  const notch = page.locator('.yqt-notch');
  const hint = notch.locator('.yqt-notch__hint');
  const keyboard = mode === 'keyboard';
  if (keyboard) expect(await notch.evaluate(el => el.matches(':focus-visible'))).toBe(true);
  else await expect(notch).toHaveAttribute('data-pointer-input', 'true');
  const rgb = keyboard ? [28, 28, 30] : [40, 40, 43];
  await expect(hint).toHaveCSS('background-color', `rgb(${rgb.join(', ')})`);
  await expect(hint).toHaveCSS('color', 'rgb(209, 209, 214)');
  await expect(hint).toHaveCSS('border-width', '0px');
  await expect(hint).toHaveCSS('box-shadow', 'none');
  await expect(hint).toHaveCSS('background-image', 'none');
  await expect(hint).toHaveCSS('outline-style', keyboard ? 'solid' : 'none');
  const box = await hint.boundingBox();
  const x = Math.floor(box.x + box.width / 2);
  const y = Math.ceil(box.y);
  const png = await page.screenshot({ omitBackground: true, scale: 'css' });
  // Compare the straight top edge with its interior. The outline sits outside
  // the pill only during keyboard focus and must also reach the framebuffer.
  const [edge, interior, outside] = await samplePixels(page, png, [[x, y], [x, y + 1], [x, y - 2]]);
  expect(edge.slice(0, 3)).toEqual(rgb);
  expect(interior.slice(0, 3)).toEqual(rgb);
  if (keyboard) expect(Math.max(...outside.slice(0, 3))).toBeGreaterThan(100);
  else expect(outside.slice(0, 3)).toEqual([0, 0, 0]);
}

for (const theme of ['light', 'dark']) {
  test(`@visual top notch ${theme}: top-edge hover, painted contour, keyboard and accessibility`, async ({ page, diagnostics }, testInfo) => {
    const data = await loadCurrent(page);
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await settle(page);
    const requests = diagnostics.requests.length;
    expect(requests, 'The current page starts from one completed service snapshot').toBe(1);
    // Compact/preview reuse that snapshot; each real panel wake refreshes once.
    let completedRestores = 0;
    const expectNoNewRequests = message =>
      expect(diagnostics.requests, message).toHaveLength(requests + completedRestores);
    const nextCurrentResponse = () => page.waitForResponse(response =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/v1/yunqi/learning/current');
    const collapse = page.getByRole('button', { name: '收起为贴顶刘海', exact: true });
    const compact = page.getByRole('button', { name: /^速览运气通/ });
    const expand = page.getByRole('button', { name: /^展开运气通/ });
    const notch = page.locator('.yqt-notch');
    // Keep the pointer off the future notch while exercising keyboard-only acceptance.
    await page.mouse.move(8, 200);
    await collapse.press('Enter');
    await page.setViewportSize({ width: 416, height: 184 });
    await expect(compact).toBeFocused();
    expectNoNewRequests('Collapsing and focusing the compact notch do not refresh');
    await expect(notch).toContainText(data.facts.stemBranch.ganzhi);
    await expect(page.getByRole('main')).toHaveCount(0);
    await expectContour(page, 'compact');
    const compactRow = notch.locator('.yqt-notch__compact');
    await expect(compactRow.locator('.yqt-notch__progress-ring')).toHaveCSS('width', '16px');
    await expect(compactRow.locator('.yqt-notch__compact-title')).toHaveCSS('font-size', '12px');
    await expect(compactRow.locator('.yqt-notch__badge')).toHaveCSS('font-size', '11px');
    await expect(compactRow.locator('.yqt-notch__badge')).toHaveCSS('font-weight', '500');
    await screenshot(page, testInfo, `notch-compact-${theme}`);
    expect((await scanAccessibility(page)).violations).toEqual([]);
    await compact.press('Space');
    await expect(expand).toBeFocused();
    expectNoNewRequests('Keyboard preview and focus reuse the existing summary');
    await expect(notch).toContainText(`${data.facts.suiYun.element}运${data.facts.suiYun.state}`);
    await expectContour(page, 'preview');
    await expectHintFinish(page, 'keyboard');
    // Chromium may keep :focus-visible when a pointer takes over from the
    // keyboard. Confirm the actual pill edge after a move without a click.
    const hintBox = await notch.locator('.yqt-notch__hint').boundingBox();
    await page.mouse.move(hintBox.x + hintBox.width / 2, hintBox.y + hintBox.height / 2);
    await expectHintFinish(page, 'hover');
    await page.mouse.move(8, 200);
    await checkPreviewText(page, testInfo);
    const footer = notch.locator('.yqt-notch__footer');
    await expect(footer).toHaveCSS('border-style', 'none');
    // Chromium may serialize 6.5% alpha at 8-bit precision (17/255).
    const expectedStripColor = await page.evaluate(() => {
      const swatch = document.createElement('span');
      swatch.style.backgroundColor = 'rgba(255, 255, 255, 0.065)';
      document.body.append(swatch);
      const color = getComputedStyle(swatch).backgroundColor;
      swatch.remove();
      return color;
    });
    await expect(footer).toHaveCSS('background-color', expectedStripColor);
    await expect(footer).toHaveCSS('border-radius', '14px');
    await expect(footer).toHaveCSS('padding', '7px 10px 7px 12px');
    // The service currently supplies three qi tones. Exercise the additional, explicit
    // strong-relation presentation without relabeling or upgrading a real calculation.
    const palette = await notch.locator('.yqt-notch__footer .yqt-notch__badge').evaluate(badge => {
      const probe = badge.cloneNode(true);
      badge.after(probe);
      try {
        return ['favorable', 'adverse', 'alert', 'neutral'].map(tone => {
          probe.dataset.tone = tone;
          const style = getComputedStyle(probe);
          return [style.color, style.backgroundColor, style.borderStyle, style.padding];
        });
      } finally {
        probe.remove();
      }
    });
    expect(palette).toEqual([
      ['rgb(125, 211, 252)', 'rgba(56, 189, 248, 0.22)', 'none', '2px 10px'],
      ['rgb(255, 179, 64)', 'rgba(255, 159, 10, 0.16)', 'none', '2px 10px'],
      ['rgb(255, 133, 105)', 'rgba(255, 107, 74, 0.18)', 'none', '2px 10px'],
      ['rgba(255, 255, 255, 0.78)', 'rgba(255, 255, 255, 0.1)', 'none', '2px 10px'],
    ]);
    await screenshot(page, testInfo, `notch-preview-${theme}`);
    expect((await scanAccessibility(page)).violations).toEqual([]);
    expectNoNewRequests('Preview appearance, pointer focus and accessibility do not refresh');
    await expand.press('Escape');
    await expect(compact).toBeFocused();
    expectNoNewRequests('Escape returns to the cached compact summary');

    // A larger transparent host represents the space outside the native HWND.
    await page.setViewportSize({ width: 480, height: 240 });
    await page.mouse.move(240, 0);
    await expect(expand).toBeVisible();
    for (let i = 0; i < 4; i += 1) {
      await page.mouse.move(8, 230);
      await page.mouse.move(240, 0);
      expectNoNewRequests('Hover cycle ' + i + ' does not refresh');
    }
    await expectNotchGeometry(page, 'preview');
    await page.mouse.move(8, 230);
    await expectNotchGeometry(page, 'compact');
    expectNoNewRequests('Hovering in and out leaves the business request count unchanged');
    // Aim at the visible element's coordinates. Locator.click() on the action
    // alone cannot distinguish a surface-sized target from the former small button.
    const targets = ['.yqt-notch__preview .yqt-notch__progress-ring', '.yqt-notch__annual strong',
      '.yqt-notch__footer .yqt-notch__badge', 'body-padding', 'left-ear', 'right-ear', '.yqt-notch__hint'];
    for (const [index, target] of targets.entries()) {
      if (index) {
        await page.mouse.move(8, 230);
        await collapse.click();
        await page.setViewportSize({ width: 480, height: 240 });
        expectNoNewRequests(target + ': re-collapsing does not refresh');
      }
      await page.mouse.move(240, 0);
      const body = await expectNotchGeometry(page, 'preview');
      const box = ['body-padding', 'left-ear', 'right-ear'].includes(target)
        ? null : await notch.locator(target).boundingBox();
      const [x, y] = target === 'left-ear' ? [body.x - 2, 1]
        : target === 'right-ear' ? [body.x + body.width + 1, 1]
        : target === 'body-padding' ? [body.x + body.width / 2, body.height - 4]
        : [box.x + box.width / 2, box.y + box.height / 2];
      expectNoNewRequests(target + ': preview uses the cached summary');
      let refreshed;
      if (target === '.yqt-notch__hint') {
        await page.mouse.move(x, y);
        await expectHintFinish(page, 'hover');
        await page.mouse.down();
        await expectHintFinish(page, 'pressed');
        expectNoNewRequests(target + ': pressing without restoring does not refresh');
        refreshed = nextCurrentResponse();
        await page.mouse.up();
      } else {
        refreshed = nextCurrentResponse();
        await page.mouse.click(x, y);
      }
      await page.setViewportSize({ width: 400, height: 860 });
      await expect(collapse, target).toBeFocused();
      const response = await refreshed;
      expect(response.status(), target + ': waking refresh succeeds').toBe(200);
      expect(await response.finished(), target + ': waking refresh completes').toBeNull();
      completedRestores += 1;
      expectNoNewRequests(target + ': waking adds exactly one business request');
      expect(diagnostics.requests.at(-1)).toEqual({ method: 'GET', url: response.url(), body: null });
    }
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    expect(completedRestores).toBe(targets.length);
    expect(diagnostics.requests).toHaveLength(requests + completedRestores);
  });
}


// Each service snapshot has a different annual element, while the progress mark has one brand color.
for (const [year, element] of [[2023, '火'], [2024, '土'], [2025, '金'], [2026, '水'], [2027, '木']]) {
  test(`LCD progress ring, year label and relation follow the ${year} snapshot`, async ({ page }, testInfo) => {
    await useCalculatedCurrentSnapshot(page, `${year}-11-29T12:00:00+08:00`);
    const received = page.waitForResponse(response => response.url().endsWith('/learning/current'));
    await page.goto('/yunqi/current');
    const { data } = await (await received).json();
    const annual = `${data.facts.suiYun.element}运${data.facts.suiYun.state}`;
    await expect(page.getByRole('region', { name: '当步运', exact: true })).toBeVisible();
    await page.mouse.move(8, 200);
    await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
    await page.setViewportSize({ width: 416, height: 184 });
    const notch = page.locator('.yqt-notch');
    const compact = notch.locator('.yqt-notch__compact');
    const preview = notch.locator('.yqt-notch__preview');
    await expectNotchGeometry(page, 'compact');
    expect(data.facts.suiYun.element).toBe(element);
    const ganzhi = data.facts.stemBranch.ganzhi;
    await expect(compact.locator('.yqt-notch__compact-title')).toHaveText(`${ganzhi} · ${data.facts.currentStep.name}`);
    const compactFit = await compact.evaluate(row => {
      const title = row.querySelector('.yqt-notch__compact-title');
      const badge = row.querySelector('.yqt-notch__badge');
      const terms = [...title.children, ...badge.children].filter(node => !node.classList.contains('yqt-notch__separator'));
      const bounds = row.getBoundingClientRect();
      const first = row.firstElementChild.getBoundingClientRect();
      const last = badge.getBoundingClientRect();
      return {
        label: badge.textContent, stage: title.textContent,
        clipped: terms.filter(term => term.scrollWidth > term.clientWidth + 1).map(term => term.textContent),
        leftInset: first.left - bounds.left, rightInset: bounds.right - last.right,
      };
    });
    await testInfo.attach('compact-label-clearance', { body: JSON.stringify(compactFit), contentType: 'application/json' });
    expect(compactFit.clipped).toEqual([]);
    expect(Math.min(compactFit.leftInset, compactFit.rightInset)).toBeGreaterThanOrEqual(7);
    for (const layer of [compact, preview]) {
      if (layer === preview) {
        await notch.press('Space');
        await expectNotchGeometry(page, 'preview');
      }
      const ring = layer.locator('svg.yqt-notch__progress-ring');
      const label = layer.locator('.yqt-notch__ganzhi');
      await expect(ring).toHaveText('');
      await expect(ring).toHaveAttribute('aria-hidden', 'true');
      await expect(ring).toHaveCSS('width', '16px');
      await expect(ring).toHaveCSS('height', '16px');
      await expect(label).toHaveText(ganzhi);
      await expect(label).toHaveCSS('font-size', '12px');
      const ringBox = await ring.boundingBox();
      const labelBox = await label.boundingBox();
      expect(labelBox.x).toBeGreaterThan(ringBox.x + ringBox.width);
      expect(Math.abs(labelBox.y + labelBox.height / 2 - ringBox.y - ringBox.height / 2)).toBeLessThan(2);
      const track = ring.locator('.yqt-notch__track');
      const arc = ring.locator('.yqt-notch__arc');
      await expect(track).toHaveCSS('fill', 'none');
      await expect(arc).toHaveCSS('fill', 'none');
      await expect(track).toHaveCSS('stroke', 'rgba(255, 255, 255, 0.14)');
      await expect(arc).toHaveCSS('stroke', 'rgb(52, 211, 153)');
      await expect(arc).toHaveCSS('stroke-width', '2.5px');
      if (year === 2026) {
        const state = layer === preview ? 'preview' : 'compact';
        await expectNotchInk(page, await page.screenshot({ omitBackground: true, scale: 'device' }), state, testInfo);
        const png = await ring.screenshot({ scale: 'css' });
        const [center, rightStroke] = await samplePixels(page, png, [[8, 8], [14, 8]]);
        expect(center).toEqual([0, 0, 0, 255]);
        expect(rightStroke[1]).toBeGreaterThan(160);
        expect(rightStroke[1]).toBeGreaterThan(rightStroke[0] + 80);
      }
      const dash = await arc.getAttribute('stroke-dasharray');
      expect(parseFloat(dash) / 100).toBeCloseTo(data.facts.yearElapsedRatio, 2);
      expect(Math.abs(parseFloat(dash) / 100 - data.facts.currentStepProgress.elapsedRatio)).toBeGreaterThan(0.1);
    }
    await expect(preview.locator('.yqt-notch__year')).toHaveText(`${ganzhi} · ${year} 年度运气 · 当下`);
    await expect(preview.locator('.yqt-notch__annual strong')).toHaveText(annual);
    await expect(preview.locator('.yqt-notch__badge')).toHaveText(data.currentQi.label);
    if (year === 2026) {
      const silver = 'rgb(216, 224, 220)';
      const annualMetal = preview.locator('.yqt-notch__qi .yqt-notch__dot[data-element="metal"]');
      await expect(annualMetal).toHaveCSS('background-color', silver);
      await expect(annualMetal).toHaveCSS('border-style', 'none');
      for (const zone of [compact, preview.locator('.yqt-notch__footer')]) {
        const metal = zone.locator('.yqt-notch__dot[data-element="metal"]');
        await expect(metal).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(metal).toHaveCSS('border-top-color', silver);
      }
      const badge = preview.locator('.yqt-notch__badge');
      await expect(badge).toHaveCSS('background-color', 'rgba(56, 189, 248, 0.22)');
      await expect(badge).toHaveCSS('color', 'rgb(125, 211, 252)');
    }
  });
}

test('an annual-only view pairs a neutral track with the year and annual result', async ({ page }) => {
  await page.goto('/yunqi/year/2026');
  await expect(page.getByRole('heading', { name: '年度概览', exact: true })).toBeVisible();
  await page.mouse.move(8, 200);
  await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
  await page.setViewportSize({ width: 416, height: 184 });
  const notch = page.locator('.yqt-notch');
  await expectNotchGeometry(page, 'compact');
  await expect(notch.locator('.yqt-notch__compact-title')).toHaveText('丙午 · 水运太过');
  await expect(notch).not.toHaveAccessibleDescription(/年度进度/);
  const track = notch.locator('.yqt-notch__compact .yqt-notch__track');
  await expect(track).toHaveCSS('stroke', 'rgba(255, 255, 255, 0.14)');
  await expect(notch.locator('.yqt-notch__arc')).toHaveCount(0);
  await expect(notch.locator('.yqt-notch__badge')).toHaveCount(0);
  await notch.press('Space');
  await expectNotchGeometry(page, 'preview');
  await expect(notch.locator('.yqt-notch__year')).toHaveText('丙午 · 2026 年度运气 · 所选年度');
  await expect(notch.locator('.yqt-notch__annual strong')).toHaveText('水运太过');
});

async function recordFrames(notch) {
  return notch.evaluateHandle(element => {
    const samples = [];
    let frame;
    function sample(time) {
      const rect = element.getBoundingClientRect();
      const layer = getComputedStyle(element.querySelector('.yqt-notch__preview'));
      samples.push({ time, width: rect.width, height: rect.height, center: rect.x + rect.width / 2,
        opacity: Number(layer.opacity), filter: layer.filter });
      frame = requestAnimationFrame(sample);
    }
    frame = requestAnimationFrame(sample);
    return { stop() { cancelAnimationFrame(frame); return samples; } };
  });
}

async function stopRecording(handle) {
  const samples = await handle.evaluate(recording => recording.stop());
  await handle.dispose();
  return samples;
}

function checkMovingShell(samples, mode) {
  const moving = samples.filter(({ width, height }) => width > 187.7 && width < 371.9 && height > 36.1 && height < 167.9);
  expect(moving.length).toBeGreaterThan(0);
  expect(Math.max(...samples.map(s => s.center)) - Math.min(...samples.map(s => s.center))).toBeLessThanOrEqual(1);
  if (mode === 'light') {
    for (const sample of moving) expect(['none', 'blur(0px)']).toContain(sample.filter);
  }
}

test.describe('first launch with no saved motion preference', () => {
  test.use({ motionMode: 'full', motionPreference: null, cachedIdleFrames: 'reduced' });

  test('Standard is selected and a real hover paints intermediate widths', async ({ page }) => {
    await loadCurrent(page);
    expect(await page.evaluate(() => localStorage.getItem('yunqi-motion'))).toBeNull();
    await page.getByText('动效设置', { exact: true }).click();
    await expect(page.getByRole('radio', { name: '标准', exact: true })).toBeChecked();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
    await page.setViewportSize({ width: 480, height: 240 });
    const notch = page.locator('.yqt-notch');
    await expect(notch).toHaveAttribute('data-notch-motion', 'standard');
    await expectNotchGeometry(page, 'compact');
    const opening = await recordFrames(notch);
    await page.mouse.move(240, 0);
    await expectNotchGeometry(page, 'preview');
    const samples = await stopRecording(opening);
    checkMovingShell(samples, 'standard');
    expect(samples.some(s => s.width > 372.1 || s.height > 168.1)).toBe(true);
    expect(samples.some(s => s.opacity > 0 && s.opacity < 1)).toBe(true);
    const closing = await recordFrames(notch);
    await page.mouse.move(8, 230);
    await expectNotchGeometry(page, 'compact');
    checkMovingShell(await stopRecording(closing), 'standard');
  });
});

test.describe('automatic motion with a slow-frame cache', () => {
  test.use({ motionMode: 'full', cachedIdleFrames: 'reduced' });

  test('a real top-edge hover interpolates shell width after an automatic downgrade', async ({ page }) => {
    await loadCurrent(page);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'reduced');
    await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
    await page.setViewportSize({ width: 480, height: 240 });
    const notch = page.locator('.yqt-notch');
    await expect(notch).toHaveAttribute('data-notch-motion', 'light');
    await expectNotchGeometry(page, 'compact');
    const opening = await recordFrames(notch);
    await page.mouse.move(240, 0);
    await expectNotchGeometry(page, 'preview');
    checkMovingShell(await stopRecording(opening), 'light');
    await page.mouse.move(8, 230);
    await expectNotchGeometry(page, 'compact');
  });
});

for (const deviceScaleFactor of [1, 1.25, 1.5, 2]) {
  test.describe(`edge rasterization at DPR ${deviceScaleFactor}`, () => {
    test.use({ deviceScaleFactor });

    test('the concave ears and lower corners retain fractional pixel coverage and exclude exterior pointer hits', async ({ page }, testInfo) => {
      await loadCurrent(page);
      await page.getByRole('button', { name: '收起为贴顶刘海' }).click();
      await page.mouse.move(8, 200);
      await page.setViewportSize({ width: 480, height: 240 });
      for (const state of ['compact', 'preview']) {
        if (state === 'preview') await page.mouse.move(240, 0);
        const { x, width, height } = await expectNotchGeometry(page, state);
        const png = await page.screenshot({ omitBackground: true, scale: 'device' });
        await expectNotchInk(page, png, state, testInfo);
        const evidence = await page.evaluate(async ({ encoded, x, width, height }) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          const ratio = canvas.width / innerWidth;
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          function partialCoverage(left, top, right, bottom) {
            const levels = new Set();
            for (let py = Math.ceil(top * ratio); py < Math.floor(bottom * ratio); py++) {
              for (let px = Math.ceil(left * ratio); px < Math.floor(right * ratio); px++) {
                const alpha = pixels[(py * canvas.width + px) * 4 + 3];
                if (alpha > 0 && alpha < 255) levels.add(alpha);
              }
            }
            return levels.size;
          }
          const r = height === 36 ? 18 : 40;
          const right = x + width;
          const passthrough = [[x - 9, 8], [right + 8, 8], [x + 1, height - 1], [right - 2, height - 1]];
          const topEdgeHit = document.elementFromPoint(x + width / 2, 0)?.getAttribute('data-shell');
          return { ratio, topEdgeHit, levels: [partialCoverage(x - 10, 0, x, 10), partialCoverage(right, 0, right + 10, 10),
            partialCoverage(x, height - r, x + r, height), partialCoverage(right - r, height - r, right, height)],
            exteriorHits: passthrough.filter(([px, py]) => document.elementFromPoint(px, py)?.closest('.yqt-notch')) };
        }, { encoded: png.toString('base64'), x, width, height });
        expect(evidence.ratio).toBe(deviceScaleFactor);
        expect(evidence.topEdgeHit).toBe('fill');
        expect(evidence.levels.every(count => count >= 2), `each curved edge has subpixel coverage: ${evidence.levels}`).toBe(true);
        expect(evidence.exteriorHits).toEqual([]);
        await testInfo.attach(`${state}-edges-dpr-${deviceScaleFactor}`, { body: JSON.stringify(evidence), contentType: 'application/json' });
      }
    });
  });
}

test.describe('interrupted standard hover', () => {
  test.use({ motionMode: 'full', motionPreference: 'full' });

  async function compactNotch(page) {
    await loadCurrent(page);
    await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
    await page.setViewportSize({ width: 480, height: 240 });
    await expectNotchGeometry(page, 'compact');
    return page.locator('.yqt-notch');
  }

  test('re-entry at about 350 px keeps the ring inside while the shell is still contracting', async ({ page }, testInfo) => {
    const notch = await compactNotch(page);
    await page.mouse.move(240, 0);
    await expectNotchGeometry(page, 'preview');
    // Step the shell clock so that automation latency cannot miss the narrow
    // early-reversal window. Pointer events still use the real button.
    await page.clock.install({ time: new Date('2030-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2030-01-01T00:00:01Z'));
    const watch = await notch.evaluateHandle(observeNotchInterruption);
    await page.mouse.move(8, 230);
    let before;
    for (let i = 0; i < 22; i++) {
      await page.clock.runFor(16);
      before = await watch.evaluate(w => w.snapshot());
      if (before.width <= 356) break;
    }
    expect(before.width).toBeGreaterThanOrEqual(343);
    await page.mouse.move(240, 0);
    const reversed = [];
    for (let i = 0; i < 48; i++) {
      await page.clock.runFor(16);
      reversed.push(await watch.evaluate(w => w.snapshot()));
    }
    await watch.evaluate(w => w.stop());
    await watch.dispose();
    await testInfo.attach('early-reversal', { body: JSON.stringify({ before, reversed }), contentType: 'application/json' });
    expect(Math.min(...reversed.map(f => f.width))).toBeLessThan(before.width - 5);
    const index = reversed.findIndex(f => f.targetOpacity === '1');
    expect(index).toBeGreaterThan(0);
    expect(reversed[index].width).toBeGreaterThan(reversed[index - 1].width);
    for (const frame of reversed.filter(f => f.ringAlpha > 0.05)) {
      expect(frame.ringInset).toBeGreaterThanOrEqual(-0.25);
    }
    expect(reversed.every(f => (f.compactAlpha > 0.25 && f.compactInset >= -0.25) ||
      (f.ringAlpha > 0.25 && f.ringInset >= -0.25))).toBe(true);
    expect(reversed.at(-1).width).toBeCloseTo(372, 0);
  });

  for (const action of ['leave', 'Escape']) {
    test(`first expansion interrupted at 190 ms by ${action} preserves the footer's visible pose`, async ({ page }, testInfo) => {
      const notch = await compactNotch(page);
      const watch = await notch.evaluateHandle(observeNotchInterruption);
      await page.mouse.move(240, 0);
      // Schedule against the actual entry effect, including its start delay.
      await watch.evaluate(w => new Promise(resolve => {
        function wait() {
          if (!w.entries.length) return requestAnimationFrame(wait);
          setTimeout(resolve, Math.max(0, w.entries[0].time + 186 - performance.now()));
        }
        wait();
      }));
      if (action === 'leave') await page.mouse.move(8, 230);
      else await page.keyboard.press('Escape');
      await expectNotchGeometry(page, 'compact');
      const { events, entries, exits, frames } = await watch.evaluate(w => w.stop());
      await watch.dispose();
      await testInfo.attach('footer-handoff', { body: JSON.stringify({ events, entries, exits, frames }), contentType: 'application/json' });
      expect(await notch.evaluate(n => n.getAnimations({ subtree: true }).filter(a => a.playState === 'paused').length)).toBe(0);
      const input = events.find(e => action === 'leave' ? e.type === 'pointerleave' : e.key === 'Escape');
      expect(input.time - entries[0].time).toBeGreaterThanOrEqual(160);
      expect(input.time - entries[0].time).toBeLessThanOrEqual(225);
      expect(exits.length).toBeGreaterThan(0);
      expect(frames.some(f => f.phase === 'collapsing' && f.targetOpacity === '1'),
        'an interrupted entrance yields before the shell starts shrinking').toBe(false);
      const { before, after } = exits[0];
      expect(Math.abs(after.rowOpacity - before.rowOpacity)).toBeLessThan(0.015);
      expect(Math.abs(after.previewOpacity - before.previewOpacity)).toBeLessThan(0.015);
      expect(Math.abs(after.top - before.top)).toBeLessThan(0.25);
      expect(Math.abs(after.blur - before.blur)).toBeLessThan(0.05);
      let lastOpacity = after.rowOpacity * after.previewOpacity;
      for (const frame of frames.filter(f => f.time >= after.time && f.targetOpacity === '0')) {
        const opacity = frame.rowOpacity * frame.previewOpacity;
        expect(opacity).toBeLessThanOrEqual(lastOpacity + 0.015);
        if (opacity > 0.05) expect(Math.abs(frame.top - before.top)).toBeLessThan(0.25);
        lastOpacity = opacity;
      }
    });
  }

  test('re-entering during contraction reverses the visible contour without snapping to compact', async ({ page }) => {
    await loadCurrent(page);
    await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
    await page.setViewportSize({ width: 480, height: 240 });
    await expectNotchGeometry(page, 'compact');
    const notch = page.locator('.yqt-notch');
    await page.mouse.move(240, 0);
    await expectNotchGeometry(page, 'preview');
    await page.mouse.move(8, 230);
    const observation = await notch.evaluateHandle(element => new Promise(resolve => {
      const frames = [];
      function watch() {
        const rect = element.getBoundingClientRect();
        const box = element.querySelector('[data-shell="fill"]').getBBox();
        const opacity = selector => Number(getComputedStyle(element.querySelector(selector)).opacity);
        const headerOpacity = opacity('.yqt-notch__preview') * opacity('.yqt-notch__header');
        const ringInside = selector => {
          const ring = element.querySelector(selector + ' .yqt-notch__progress-ring').getBoundingClientRect();
          return ring.left >= rect.left && ring.right <= rect.right;
        };
        frames.push({ width: rect.width, silhouette: box.width + 2 * box.x, center: rect.x + rect.width / 2,
          visibleSummary: Math.max(ringInside('.yqt-notch__compact') ? opacity('.yqt-notch__compact') : 0,
            ringInside('.yqt-notch__preview') ? headerOpacity : 0) });
        if (frames.length === 1) resolve({ frames, stop() { cancelAnimationFrame(id); return frames; } });
        id = requestAnimationFrame(watch);
      }
      let id;
      function start() {
        const width = element.getBoundingClientRect().width;
        if (element.dataset.motionPhase === 'collapsing' && width < 320 && width > 188.6) watch();
        else id = requestAnimationFrame(start);
      }
      id = requestAnimationFrame(start);
    }));
    await page.mouse.move(240, 0);
    await expectNotchGeometry(page, 'preview');
    const frames = await stopRecording(observation);
    expect(await notch.evaluate(n => n.getAnimations({ subtree: true }).filter(a => a.playState === 'paused').length)).toBe(0);
    expect(Math.min(...frames.map(frame => frame.width))).toBeGreaterThan(187.7);
    expect(frames.some(frame => frame.width > 368)).toBe(true);
    for (const frame of frames) {
      expect(Math.abs(frame.width - frame.silhouette)).toBeLessThan(0.05);
      expect(Math.abs(frame.center - 240)).toBeLessThan(0.55);
      expect(frame.visibleSummary, 'the compact or preview summary survives a reversal').toBeGreaterThan(0.25);
    }
  });
});
