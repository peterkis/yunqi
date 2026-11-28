import { expect, waitForAnimations } from './fixtures.mjs';

export async function expectMoreRows(page) {
  const more = page.getByRole('navigation', { name: '更多运气分析', exact: true });
  const rows = more.locator('.current-more__list > li > a, .current-more__list > li > details > summary');
  await expect(rows).toHaveText(['其余阶段', '年度详情', '指定时点', '计算说明与版本', '动效设置']);
  await waitForAnimations(page);
  await expect(async () => {
    const metrics = await rows.evaluateAll(elements => elements.map(element => ({
      height: element.getBoundingClientRect().height,
      tag: element.tagName,
      insideCard: Boolean(element.closest('.ds-info-card')),
      chevrons: element.querySelectorAll('svg[aria-hidden="true"]').length,
    })));
    expect(metrics.map(row => row.tag)).toEqual(['SUMMARY', 'A', 'A', 'SUMMARY', 'SUMMARY']);
    for (const row of metrics) {
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.height).toBe(metrics[0].height);
      expect(row.insideCard).toBe(false);
      expect(row.chevrons).toBe(1);
    }
  }).toPass({ timeout: 10_000 });
  // Borders belong to the list items, so disclosure and anchor target heights match.
  const items = more.locator('.current-more__list > li');
  for (let index = 1; index < 5; index += 1) {
    await expect(items.nth(index)).toHaveCSS('border-top-width', '1px');
    const colors = await items.nth(index).evaluate(element => {
      const swatch = document.createElement('span');
      swatch.style.color = 'var(--border-subtle)';
      element.append(swatch);
      const result = [getComputedStyle(element).borderTopColor, getComputedStyle(swatch).color];
      swatch.remove();
      return result;
    });
    expect(colors[0]).toBe(colors[1]);
  }
}

export async function expectRelationSources(disclosure) {
  await expect(disclosure.locator('ul, li')).toHaveCount(0);
  await expect(disclosure.getByText('教学口径，待专家确认', { exact: false })).toHaveCount(0);
  const sources = disclosure.locator('.learning-source');
  expect(await sources.count()).toBeGreaterThan(0);
  await waitForAnimations(disclosure.page());
  for (const source of await sources.all()) {
    await expect(source).toHaveText(/^《.+》/);
    await expect(source).not.toContainText('新窗口');
    await expect(source).toHaveCSS('font-size', '12px');
    const metrics = await source.evaluate(element => {
      const swatch = document.createElement('span');
      swatch.style.color = 'var(--accent)';
      element.append(swatch);
      const result = {
        color: getComputedStyle(element).color, tokenColor: getComputedStyle(swatch).color,
        width: element.getBoundingClientRect().width, rowWidth: element.parentElement.getBoundingClientRect().width,
      };
      swatch.remove();
      return result;
    });
    expect(metrics.color).toBe(metrics.tokenColor);
    expect(metrics.width).toBeLessThanOrEqual(metrics.rowWidth + 1);
    await expect(source).not.toHaveAttribute('href');
    await expect(source.locator('svg')).toHaveCount(0);
    await expect(source).toHaveCSS('border-radius', '999px');
    await expect(source).toHaveAttribute('title', /《.+》/);
  }
}

export async function expectTextLink(page, link) {
  await link.evaluate(element => element.blur());
  await page.mouse.move(0, 0);
  await expect(link).toHaveCSS('text-decoration-line', 'none');
  await link.hover();
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await page.mouse.move(0, 0);
  await page.keyboard.press('Tab');
  await link.focus();
  await expect(link).toBeFocused();
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
  await expect(link).toHaveCSS('outline-width', '2px');
  await expect(link).toHaveCSS('outline-offset', '2px');
}

export async function expectClassicsAlignment(page) {
  await expect(page.locator('.current-classics')).toBeVisible();
  await waitForAnimations(page);
  await expect(async () => {
    const layout = await page.locator('.current-classics').evaluate(view => {
      const bounds = element => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      };
      return {
        panel: bounds(view.closest('.panel-shell')),
        track: bounds(view.querySelector('.current-classics__segments')),
        cards: [...view.querySelectorAll('.current-classics__readings > .classics-card')].map(bounds),
      };
    });
    expect(layout.cards.length).toBeGreaterThan(0);
    expect(layout.track.left - layout.panel.left).toBe(16);
    expect(layout.panel.right - layout.track.right).toBe(16);
    for (const card of layout.cards) {
      expect(Math.abs(card.left - layout.track.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(card.right - layout.track.right)).toBeLessThanOrEqual(1);
    }
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press('Tab');
  const readings = page.locator('.current-classics__readings');
  await readings.focus();
  await expect(readings).toBeFocused();
  await expect(readings).toHaveCSS('outline-width', '2px');
  await expect(readings).toHaveCSS('outline-offset', '2px');
  const focus = await readings.evaluate(region => {
    const rect = region.getBoundingClientRect();
    const main = region.closest('main').getBoundingClientRect();
    const style = getComputedStyle(region);
    const reach = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
    return { left: rect.left - reach - main.left, right: main.right - rect.right - reach,
      top: rect.top - reach - main.top, bottom: main.bottom - rect.bottom - reach };
  });
  for (const clearance of Object.values(focus)) expect(clearance).toBeGreaterThanOrEqual(0);
}

export async function expectNotchGeometry(page, state) {
  const notch = page.locator(`.yqt-notch[data-state="${state}"]`);
  const [width, height, radius] = state === 'compact' ? [172, 28, 12] : [348, 88, 22];
  let metrics;
  await expect(async () => {
    metrics = await notch.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const css = getComputedStyle(element);
      return {
        width: rect.width, height: rect.height, x: rect.x, y: rect.y,
        viewport: innerWidth, right: innerWidth - rect.right,
        background: css.backgroundColor, border: css.borderTopWidth, shadow: css.boxShadow,
        radius: [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomLeftRadius, css.borderBottomRightRadius],
        ears: ['::before', '::after'].map(pseudo => {
          const style = getComputedStyle(element, pseudo);
          return [style.width, style.height, style.top, style.backgroundImage];
        }),
        backgrounds: ['html', 'body', '#root', '.theme-root', '.panel-viewport'].map(selector => {
          const style = getComputedStyle(document.querySelector(selector));
          return [style.backgroundColor, style.backgroundImage];
        }),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(metrics).toMatchObject({ width, height, y: 0, background: 'rgb(0, 0, 0)', border: '0px', shadow: 'none',
      radius: ['0px', '0px', `${radius}px`, `${radius}px`], overflow: 0 });
    expect(Math.abs(metrics.x - metrics.right)).toBeLessThanOrEqual(1);
    expect(metrics.x).toBeGreaterThanOrEqual(12);
    for (const ear of metrics.ears) expect(ear).toEqual(['12px', '12px', '0px', expect.stringContaining('radial-gradient')]);
    for (const background of metrics.backgrounds) expect(background).toEqual(['rgba(0, 0, 0, 0)', 'none']);
  }).toPass({timeout: 10_000});
  return metrics;
}
