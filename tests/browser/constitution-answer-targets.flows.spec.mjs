import { test, expect, waitForAnimations } from './fixtures.mjs';
import { openConstitutionAnswerEdit } from './constitution-helpers.mjs';

async function readingBounds(viewport) {
  return viewport.evaluate(n => {
    const bounds = n.getBoundingClientRect();
    return { top: bounds.top + (parseFloat(getComputedStyle(n).scrollPaddingTop) || 0), bottom: bounds.bottom };
  });
}

test('dimension progress follows available height until the clinician chooses a disclosure state', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto('/yunqi/constitution');
  await page.getByRole('radio', { name: '男性量表', exact: true }).click();

  const form = page.getByRole('form', { name: '中医体质量表' });
  const toggle = form.getByRole('button', { name: '体质维度作答进度' });
  const grid = form.getByRole('list', { name: '九种体质作答进度' });
  const viewport = page.locator('.panel-shell__content');
  const fifth = form.getByRole('radio', { name: '5 总是（非常）', exact: true });
  await page.evaluate(() => document.fonts.ready);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await waitForAnimations(page);
  const reading = await readingBounds(viewport);
  expect((await grid.boundingBox()).y).toBeGreaterThanOrEqual(reading.top);
  const last = await fifth.boundingBox();
  expect(last.y + last.height).toBeLessThanOrEqual(reading.bottom);

  await page.setViewportSize({ width: 400, height: 820 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(grid).toBeHidden();
  await page.setViewportSize({ width: 400, height: 640 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(grid).toBeHidden();
  await page.setViewportSize({ width: 400, height: 860 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(grid).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 400, height: 640 });
  await page.setViewportSize({ width: 400, height: 860 });
  await waitForAnimations(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await form.getByRole('button', { name: '更换', exact: true }).click();
  await form.getByRole('radio', { name: '女性量表', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});

for (const [width, height, edition] of [[400, 860, '男性量表'], [400, 640, '男性量表'], [320, 640, '女性量表']]) {
  test(`question and five stationary answer targets remain visible at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/yunqi/constitution');
    await page.getByRole('radio', { name: edition }).click();
    const form = page.getByRole('form', { name: '中医体质量表' });
    const choices = form.getByRole('radiogroup').getByRole('radio');
    const heading = form.locator('h3.constitution-question-title');
    const position = form.locator('.constitution-position');
    const viewport = page.locator('.panel-shell__content');
    await page.evaluate(() => document.fonts.ready);
    await waitForAnimations(page);
    const main = await readingBounds(viewport);
    const bounds = () => choices.evaluateAll(items => items.map(item => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return { x, y, width, height };
    }));
    async function expectReadable() {
      const title = await heading.boundingBox();
      const targets = await bounds();
      expect(targets).toHaveLength(5);
      expect(title.y).toBeGreaterThanOrEqual(main.top);
      expect(title.y + title.height).toBeLessThan(targets[0].y);
      expect(targets.at(-1).y + targets.at(-1).height).toBeLessThanOrEqual(main.bottom);
      return targets;
    }
    function clickFifth(targets) {
      const last = targets.at(-1);
      return page.mouse.click(last.x + last.width / 2, last.y + last.height / 2);
    }

    // No scroll helper: this is what the doctor sees immediately on entry.
    const targets = await expectReadable();
    const questionHeights = new Set();
    for (let number = 1; number <= 26; number++) {
      await expect(position).toHaveAttribute('aria-label', new RegExp(`当前第 ${number} 题$`));
      await expect(heading).toBeFocused();
      questionHeights.add((await heading.boundingBox()).height);
      expect(await expectReadable()).toEqual(targets);
      if (number < 26) await clickFifth(targets);
    }
    expect(questionHeights.size).toBeGreaterThan(1);

    await page.keyboard.press('ArrowLeft');
    await expect(position).toHaveAttribute('aria-label', /当前第 25 题$/);
    await expect(choices.last()).toBeChecked();
    expect(await expectReadable()).toEqual(targets);

    if (height === 640) {
      // The clinician may scroll further down to the notes, then answer again.
      await viewport.evaluate(node => { node.scrollTop += 240; });
      expect((await heading.boundingBox()).y).toBeLessThan(main.top);
      await clickFifth(await bounds());
      await expect(position).toHaveAttribute('aria-label', /当前第 26 题$/);
      const corrected = await expectReadable();
      await page.keyboard.press('ArrowLeft');
      await expect(position).toHaveAttribute('aria-label', /当前第 25 题$/);
      expect(await expectReadable()).toEqual(corrected);
    }

    await clickFifth(await expectReadable());
    await expect(position).toHaveAttribute('aria-label', /当前第 26 题$/);
    await clickFifth(await expectReadable());
    await expect(form.getByRole('region', { name: '体质测评结果', exact: true })).toBeVisible();
    await openConstitutionAnswerEdit(page, 26);
    await expect(form.locator('.constitution-question-number')).toHaveText('第 26 / 26 题');
    await expect(choices.last()).toBeChecked();
    await expect(heading).toBeFocused();
  });
}

test('a late local serif font keeps the active prompt and answer targets in view', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  let releaseFont;
  const held = new Promise(resolve => { releaseFont = resolve; });
  const serif = /\/fonts\/[^/]*Serif[^/]*\.woff2$/i;
  await page.route(serif, async route => { await held; await route.continue(); });
  const requested = page.waitForRequest(request => serif.test(request.url()));
  try {
    await page.goto('/yunqi/constitution', { waitUntil: 'domcontentloaded' });
    await page.getByRole('radio', { name: '男性量表' }).click();
    await requested;
    const screen = page.locator('.constitution-question-screen');
    const viewport = page.locator('.panel-shell__content');
    await screen.waitFor();
    // Wait only for the page entrance, leaving the deliberately delayed font pending.
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-motion-phase'));
    const main = await readingBounds(viewport);
    const heading = screen.getByRole('heading');
    const fifth = screen.getByRole('radio').last();
    const box = await fifth.boundingBox();
    expect((await heading.boundingBox()).y).toBeGreaterThanOrEqual(main.top);
    expect(box.y + box.height).toBeLessThanOrEqual(main.bottom);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(heading).toHaveText('您容易疲乏吗？');
    releaseFont();
    await page.evaluate(() => document.fonts.ready);
    await expect(heading).toBeFocused();
    expect((await heading.boundingBox()).y).toBeGreaterThanOrEqual(main.top);
    expect(await fifth.boundingBox()).toEqual(box);
  } finally {
    releaseFont();
  }
});
