import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';
import { expectTextContrast } from './visual-assertions.mjs';

async function placeName(name, ratio) {
  await name.evaluate((node, position) => {
    const panel = node.closest('main');
    const coveredTop = parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0;
    panel.scrollTop += node.getBoundingClientRect().top - panel.getBoundingClientRect().top
      - coveredTop - (panel.clientHeight - coveredTop) * position;
  }, ratio);
}

async function expectReadableMovementTitle(name, theme) {
  await placeName(name, 0.7);
  await expect(name).toHaveAttribute('data-marked', 'true');
  const ratios = await name.evaluate(node => {
    const pigment = getComputedStyle(node, '::before').getPropertyValue('--stage-marker-ink').trim();
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    const luminance = color => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      const linear = [r, g, b].map(channel => channel / 255).map(channel =>
        channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    };
    const probe = node.cloneNode(true);
    probe.hidden = true;
    node.after(probe);
    try {
      const element = probe.querySelector('[data-title-element]');
      const brush = luminance(pigment);
      // The solid pigment is the least favorable background the gradient can paint.
      return Object.fromEntries(['wood', 'fire', 'earth', 'metal', 'water'].map(kind => {
        element.dataset.titleElement = kind;
        const title = luminance(getComputedStyle(element.lastElementChild).color);
        return [kind, (Math.max(brush, title) + 0.05) / (Math.min(brush, title) + 0.05)];
      }));
    } finally {
      probe.remove();
    }
  });
  for (const [element, ratio] of Object.entries(ratios)) {
    expect(ratio, `${theme} ${element} title contrast against the solid brush pigment`).toBeGreaterThanOrEqual(4.5);
  }
}

test('only the current qi and movement names draw at 80% and reset below the scrollport', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  await waitForAnimations(page);
  const main = page.getByRole('main');
  await main.focus();
  await page.keyboard.press('Control+Home');
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(0);

  for (const kind of ['qi', 'movement']) {
    const section = page.locator(`.current-chronicle[data-kind="${kind}"]`);
    const name = section.locator('h3.current-stage-marker');
    const markerClip = () => name.evaluate(node => getComputedStyle(node, '::before').clipPath);
    await expect(name).toHaveCount(1);
    await expect(name.locator('..').locator('.current-stage-badge')).toHaveCount(1);
    await placeName(name, 1.1);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await placeName(name, 0.87);
    await expect.poll(markerClip).toBe('inset(0px 100% 0px 0px)');
    const before = await name.boundingBox();
    await placeName(name, 0.77);
    await expect(name).toHaveAttribute('data-marked', 'true');
    const duration = await name.evaluate(node => getComputedStyle(node, '::before').transitionDuration);
    expect(duration).toBe(motionMode === 'full' ? '0.8s' : '0s');
    await expect.poll(markerClip).toBe('inset(0px)');
    const after = await name.boundingBox();
    expect(after).toMatchObject({ x: before.x, width: before.width, height: before.height });
    await expect(section.locator('h3[data-marked]')).toHaveCount(1);
    await placeName(name, 0.9);
    await expect.poll(markerClip).toBe('inset(0px)');
    await placeName(name, 1.1);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await placeName(name, 0.77);
    await expect(name).toHaveAttribute('data-marked', 'true');
  }
});

test('returning to the current tab keeps ink below the reading line until the name leaves the panel', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  await waitForAnimations(page);
  const name = page.locator('.current-chronicle[data-kind="qi"] h3.current-stage-marker');
  await placeName(name, 0.7);
  await expect(name).toHaveAttribute('data-marked', 'true');
  await placeName(name, 0.9);
  await waitForAnimations(page);
  await page.getByRole('link', { name: '先天对照' }).click();
  await expect(page.getByRole('form', { name: '出生运气输入' })).toBeVisible();
  await page.getByRole('link', { name: '当下运气' }).click();
  await expect(name).toBeInViewport();
  await expect(name).toHaveAttribute('data-marked', 'true');
  await placeName(name, 1.1);
  await expect(name).not.toHaveAttribute('data-marked', 'true');
  await placeName(name, 0.77);
  await expect(name).toHaveAttribute('data-marked', 'true');
});

test('current stage headings use distinct readable marker colors and badges in each theme', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  const markerColors = { light: ['rgb(255, 232, 62)', 'rgb(255, 100, 185)'], dark: ['rgb(79, 57, 0)', 'rgb(102, 34, 71)'] };
  for (const [theme, colors] of Object.entries(markerColors)) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    await waitForAnimations(page);
    const markerBackgrounds = await page.locator('.current-stage-marker').evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node, '::before').backgroundImage));
    expect(markerBackgrounds).toEqual(colors.map(color => expect.stringContaining(color)));
    await expectReadableMovementTitle(page.locator('.current-period .current-stage-marker'), theme);
    const badges = page.locator('.current-stage-row .current-stage-badge');
    await expect(badges).toHaveText(['当前', '正在此段']);
    // Compare the resolved foreground of the current navigation node with each badge's fill.
    const currentLabel = page.locator('.current-stage-navigation [aria-current="step"] .current-stage-navigation__label').first();
    const color = await currentLabel.evaluate(node => getComputedStyle(node).color);
    for (const badge of await badges.all()) {
      await expect(badge).toHaveCSS('background-color', color);
      await expectTextContrast(badge);
    }
  }
});
