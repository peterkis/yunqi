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
    const action = notch.querySelector('button');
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
    const compact = page.getByRole('button', { name: '速览运气通', exact: true });
    const expand = page.getByRole('button', { name: '展开运气通', exact: true });
    const notch = page.locator('.yqt-notch');
    await collapse.press('Enter');
    await page.setViewportSize({ width: 196, height: 28 });
    await expect(compact).toBeFocused();
    await expect(notch).toContainText(data.facts.stemBranch.ganzhi);
    await expect(page.getByRole('main')).toHaveCount(0);
    await expectContour(page, 'compact');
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
    await page.mouse.move(210, 0);
    await expand.click();
    await page.setViewportSize({ width: 400, height: 860 });
    await expect(collapse).toBeFocused();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    expect(diagnostics.requests).toHaveLength(requests);
  });
}
