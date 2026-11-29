import { test, expect, loadCurrent, settle, screenshot, scanAccessibility } from './fixtures.mjs';
import { expectNotchGeometry } from './consistency-helpers.mjs';

async function expectContour(page, state) {
  const { x, width, height } = await expectNotchGeometry(page, state);
  const png = await page.screenshot({ omitBackground: true, scale: 'css' });
  const colors = await page.evaluate(async ({ encoded, points }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data));
  }, { encoded: png.toString('base64'), points: [
    [x + width / 2, 3], [x - 2, 1], [x + width + 1, 1],
    [x - 9, 8], [x + width + 8, 8], [x + 1, height - 1], [x + width - 2, height - 1],
  ] });
  expect(colors.slice(0, 3)).toEqual(Array(3).fill([0, 0, 0, 255]));
  expect(colors.slice(3).map(rgba => rgba[3])).toEqual([0, 0, 0, 0]);
}

// Stress the measured text boxes without changing the product data or screen-reader copy.
async function checkPreviewText(page, testInfo) {
  const samples = await page.locator('.yqt-notch').evaluate(notch => {
    const annual = notch.querySelector('.yqt-notch__annual span');
    const [stage, guest, badge] = notch.querySelectorAll('.yqt-notch__stage > span');
    const action = notch.querySelector('.yqt-notch__hint');
    const nodes = [annual, stage, guest, badge];
    const original = nodes.map(node => node.textContent);
    const right = element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().right;
    };
    try {
      annual.textContent = '司天 少阴君火 · 在泉 阳明燥金';
      stage.textContent = '终之气';
      guest.textContent = '客气阳明燥金';
      return ['相生 · 相得', '顺 · 君位臣', '不同六气，同五行'].map(label => {
        badge.textContent = label;
        return { label, annualClearance: notch.getBoundingClientRect().right - right(annual),
          actionClearance: action.getBoundingClientRect().left - Math.max(right(badge), badge.getBoundingClientRect().right),
          clipped: nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent) };
      });
    } finally {
      nodes.forEach((node, index) => { node.textContent = original[index]; });
    }
  });
  await testInfo.attach('preview-label-clearance', {body: JSON.stringify(samples), contentType: 'application/json'});
  for (const sample of samples) {
    expect(sample.clipped, sample.label).toEqual([]);
    expect(sample.annualClearance, sample.label).toBeGreaterThanOrEqual(0);
    expect(sample.actionClearance, sample.label).toBeGreaterThanOrEqual(0);
  }
}

for (const theme of ['light', 'dark']) {
  test(`@visual top notch ${theme}: top-edge hover, painted contour, keyboard and accessibility`, async ({ page, diagnostics }, testInfo) => {
    const data = await loadCurrent(page);
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await settle(page);
    const requests = diagnostics.requests.length;
    const collapse = page.getByRole('button', { name: '收起为贴顶刘海', exact: true });
    const compact = page.getByRole('button', { name: /^速览运气通/ });
    const expand = page.getByRole('button', { name: /^展开运气通/ });
    const notch = page.locator('.yqt-notch');
    await collapse.press('Enter');
    await page.setViewportSize({ width: 196, height: 28 });
    await expect(compact).toBeFocused();
    await expect(notch).toContainText(data.facts.stemBranch.ganzhi);
    await expect(page.getByRole('main')).toHaveCount(0);
    await expectContour(page, 'compact');
    const compactRow = notch.locator('.yqt-notch__compact');
    for (const [selector, size] of [['.yqt-notch__seal', '11px'], ['.yqt-notch__compact-title', '12px'], ['.yqt-notch__badge', '11px']]) {
      await expect(compactRow.locator(selector)).toHaveCSS('font-size', size);
      await expect(compactRow.locator(selector)).toHaveCSS('font-weight', '400');
    }
    await screenshot(page, testInfo, `notch-compact-${theme}`);
    expect((await scanAccessibility(page)).violations).toEqual([]);
    await compact.press('Space');
    await page.setViewportSize({ width: 372, height: 88 });
    await expect(expand).toBeFocused();
    await expect(notch).toContainText(`${data.facts.suiYun.element}运${data.facts.suiYun.state}`);
    await expectContour(page, 'preview');
    await checkPreviewText(page, testInfo);
    await screenshot(page, testInfo, `notch-preview-${theme}`);
    expect((await scanAccessibility(page)).violations).toEqual([]);
    await expand.press('Escape');
    await expect(compact).toBeFocused();

    // A larger transparent host represents the space outside the native HWND.
    await page.setViewportSize({ width: 420, height: 120 });
    await page.mouse.move(210, 0);
    await expect(expand).toBeVisible();
    for (let i = 0; i < 4; i += 1) {
      await page.mouse.move(10, 115);
      await page.mouse.move(210, 0);
    }
    await expectNotchGeometry(page, 'preview');
    await page.mouse.move(10, 115);
    await expectNotchGeometry(page, 'compact');
    // Aim at the visible element's coordinates. Locator.click() on the action
    // alone cannot distinguish a surface-sized target from the former small button.
    const targets = ['.yqt-notch__preview .yqt-notch__seal', '.yqt-notch__annual strong',
      '.yqt-notch__stage .yqt-notch__badge', 'body-padding', 'left-ear', '.yqt-notch__hint'];
    for (const [index, target] of targets.entries()) {
      if (index) {
        await page.mouse.move(8, 110);
        await collapse.press('Enter');
        await page.setViewportSize({ width: 420, height: 120 });
      }
      await page.mouse.move(210, 0);
      const body = await expectNotchGeometry(page, 'preview');
      const box = target === 'body-padding' || target === 'left-ear'
        ? null : await notch.locator(target).boundingBox();
      const [x, y] = target === 'left-ear' ? [body.x - 2, 1]
        : target === 'body-padding' ? [body.x + body.width / 2, body.height - 4]
        : [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.click(x, y);
      await page.setViewportSize({ width: 400, height: 860 });
      await expect(collapse, target).toBeFocused();
    }
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    expect(diagnostics.requests).toHaveLength(requests);
  });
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
    await page.setViewportSize({ width: 420, height: 120 });
    const notch = page.locator('.yqt-notch');
    await expect(notch).toHaveAttribute('data-notch-motion', 'standard');
    const compact = await expectNotchGeometry(page, 'compact');
    const widths = await notch.evaluateHandle(element => {
      const samples = [];
      element.addEventListener('transitionrun', event => {
        if (event.target !== element || event.propertyName !== 'width') return;
        const animation = element.getAnimations().find(item => item.transitionProperty === 'width');
        function sample() {
          samples.push(element.getBoundingClientRect().width);
          if (animation?.playState === 'running') requestAnimationFrame(sample);
        }
        sample();
      });
      return samples;
    });
    await page.mouse.move(210, 0);
    const preview = await expectNotchGeometry(page, 'preview');
    const opening = await widths.evaluate(samples => samples.splice(0));
    expect(opening.some(w => w > compact.width && w < preview.width)).toBe(true);
    await page.mouse.move(10, 115);
    await expectNotchGeometry(page, 'compact');
    const closing = await widths.jsonValue();
    expect(closing.some(w => w > compact.width && w < preview.width)).toBe(true);
    await widths.dispose();
  });
});

test.describe('automatic motion with a slow-frame cache', () => {
  test.use({ motionMode: 'full', cachedIdleFrames: 'reduced' });

  test('a real top-edge hover interpolates shell width after an automatic downgrade', async ({ page }) => {
    await loadCurrent(page);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'reduced');
    await page.getByRole('button', { name: '收起为贴顶刘海' }).press('Enter');
    await page.setViewportSize({ width: 420, height: 120 });
    const notch = page.locator('.yqt-notch');
    await expect(notch).toHaveAttribute('data-notch-motion', 'light');
    await expectNotchGeometry(page, 'compact');

    // Listen before physical pointer input. Seek a real width transition to its
    // midpoint so a heavily loaded runner need not hit a particular video frame.
    await notch.evaluate(el => {
      function observe(event) {
        if (event.target !== el || event.propertyName !== 'width') return;
        const width = el.getAnimations().find(animation => animation.transitionProperty === 'width');
        if (!width) return;
        el.removeEventListener('transitionrun', observe);
        // Sample the first painted part of the opening as the two layers crossfade.
        // The action stays below the compact badge throughout the reveal.
        for (const animation of el.getAnimations().filter(item => ['width', 'height'].includes(item.transitionProperty))) {
          const { delay } = animation.effect.getTiming();
          animation.currentTime = Number(delay) + 12;
        }
        const hint = el.querySelector('.yqt-notch__hint').getBoundingClientRect();
        const badge = el.querySelector('.yqt-notch__compact .yqt-notch__badge').getBoundingClientRect();
        el.dataset.testHintClearance = String(hint.top - badge.bottom);
        const timing = width.effect.getTiming();
        width.currentTime = Number(timing.delay) + Number(timing.duration) / 2;
        el.dataset.testMidpointWidth = String(el.getBoundingClientRect().width);
      }
      el.addEventListener('transitionrun', observe);
    });
    await page.mouse.move(210, 0);
    await expect(notch).toHaveAttribute('data-test-midpoint-width', /\d/);
    expect(Number(await notch.getAttribute('data-test-hint-clearance'))).toBeGreaterThanOrEqual(0);
    const width = Number(await notch.getAttribute('data-test-midpoint-width'));
    expect(width).toBeGreaterThan(172);
    expect(width).toBeLessThan(348);
    await expectNotchGeometry(page, 'preview');
    await page.mouse.move(8, 110);
    await expectNotchGeometry(page, 'compact');
  });
});
