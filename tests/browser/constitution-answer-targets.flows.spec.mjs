import { test, expect, waitForAnimations } from './fixtures.mjs';
import { openConstitutionAnswerEdit } from './constitution-helpers.mjs';

for (const from of [1, 25]) {
  test(`a press held across question ${from} cannot answer the next question`, async ({ page }) => {
    const scores = [];
    page.on('request', request => {
      if (request.url().endsWith('/constitution/assess')) scores.push(request.postDataJSON());
    });
    await page.goto('/yunqi/constitution');
    await page.getByRole('radio', { name: '男性量表' }).click();
    const form = page.getByRole('form', { name: '中医体质量表' });
    const position = form.locator('.constitution-position');
    const options = form.locator('.constitution-answer-options').getByRole('radio');
    await page.evaluate(() => document.fonts.ready);
    await waitForAnimations(page);
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    for (let n = 1; n < from; n++) {
      await page.keyboard.press('1');
      await page.clock.runFor(140);
    }
    await expect(position).toHaveAttribute('aria-label', new RegExp(`当前第 ${from} 题$`));
    const box = await options.nth(1).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press('1');
    await expect(options.first()).toBeChecked();
    await page.mouse.down();
    await page.clock.runFor(140);
    await expect(position).toHaveAttribute('aria-label', new RegExp(`当前第 ${from + 1} 题$`));
    await page.mouse.up();
    await page.clock.runFor(141);
    await expect(position).toHaveText(`已答 ${from} / 26`);
    await expect(options.nth(1)).not.toBeChecked();
    expect(scores).toHaveLength(0);

    // A fresh complete click at the same point still selects the new question.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(options.nth(1)).toBeChecked();
    await page.clock.runFor(140);
    if (from === 25) {
      await expect(page.getByRole('region', { name: '体质测评结果', exact: true })).toBeVisible();
      expect(scores).toHaveLength(1);
      expect(Object.values(scores[0].answers).filter(value => value === 2)).toHaveLength(1);
    } else {
      await expect(position).toHaveAttribute('aria-label', /当前第 3 题$/);
      await page.keyboard.press('3');
      await expect(options.nth(2)).toBeChecked();
    }
  });
}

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
  const ribbon = form.getByRole('progressbar', { name: '量表作答进度' });
  const viewport = page.locator('.panel-shell__content');
  const fifth = form.getByRole('radio', { name: '5 总是（非常）', exact: true });
  await page.evaluate(() => document.fonts.ready);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(ribbon).toHaveCount(0);
  await waitForAnimations(page);
  const reading = await readingBounds(viewport);
  expect((await grid.boundingBox()).y).toBeGreaterThanOrEqual(reading.top);
  const last = await fifth.boundingBox();
  expect(last.y + last.height).toBeLessThanOrEqual(reading.bottom);

  await page.setViewportSize({ width: 400, height: 820 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(grid).toBeHidden();
  await expect(ribbon).toHaveAttribute('value', '0');
  await expect(ribbon).toHaveAttribute('max', '26');
  await page.setViewportSize({ width: 400, height: 640 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(grid).toBeHidden();
  await expect(ribbon).toBeVisible();
  await page.setViewportSize({ width: 400, height: 860 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(grid).toBeVisible();
  await expect(ribbon).toHaveCount(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 400, height: 640 });
  await page.setViewportSize({ width: 400, height: 860 });
  await waitForAnimations(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(ribbon).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 400, height: 640 });
  await expect(grid).toBeVisible();
  await expect(ribbon).toHaveCount(0);
  await page.setViewportSize({ width: 400, height: 860 });

  await form.getByRole('button', { name: '更换', exact: true }).click();
  await form.getByRole('radio', { name: '女性量表', exact: true }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(ribbon).toHaveCount(0);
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
      await expect(position).toHaveAttribute('aria-label', `已答 ${number - 1} / 26 题，当前第 ${number} 题`);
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

test('large text keeps the edition popup below its trigger and the ribbon on the card', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/constitution');
  await page.addStyleTag({ content: '.theme-root { --ts-title: 30px; --ts-body: 22px; --ts-small: 18px; }' });
  await page.getByRole('radio', { name: '女性量表' }).click();
  const form = page.getByRole('form', { name: '中医体质量表' });
  const title = form.locator('.constitution-question-title');
  await expect(title).toHaveCSS('font-size', '30px');
  await expect(title).toBeFocused();
  await page.keyboard.press('1');
  await expect(form.locator('.constitution-question-number')).toHaveText('第 2 / 26 题');
  const change = form.getByRole('button', { name: '更换' });
  await change.scrollIntoViewIfNeeded();
  const header = form.locator('.constitution-question-header');
  const targets = form.locator('.constitution-answer-options [role="radio"]');
  const offsets = () => targets.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top -
    node.closest('form').querySelector('.constitution-progress-header').getBoundingClientRect().top));
  const rest = await offsets();
  await change.click();
  const confirmation = form.getByRole('alertdialog', { name: '更换将清空已作答的 1 题' });
  await expect(confirmation.getByRole('button', { name: '取消' })).toBeFocused();
  await expect(confirmation).toHaveAttribute('popover', 'auto');
  await waitForAnimations(page);
  const [row, trigger] = await Promise.all([confirmation.boundingBox(), change.boundingBox()]);
  expect(row.y).toBeGreaterThanOrEqual(trigger.y + trigger.height);
  expect(trigger.x + trigger.width).toBeLessThanOrEqual(row.x + row.width + 1);
  expect(row.x).toBeGreaterThanOrEqual(0);
  expect(row.x + row.width).toBeLessThanOrEqual(400);
  expect(await confirmation.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await offsets()).toEqual(rest);
  await page.keyboard.press('Escape');
  await expect(change).toBeFocused();
  const ribbon = form.getByRole('progressbar', { name: '量表作答进度' });
  await expect(ribbon).toHaveAttribute('value', '1');
  await expect(ribbon).toHaveCSS('height', '3px');
  const [number, track, percent] = await Promise.all([
    header.locator('.constitution-question-number').boundingBox(),
    ribbon.boundingBox(),
    header.getByText('4%', { exact: true }).boundingBox(),
  ]);
  const middle = box => box.y + box.height / 2;
  expect(middle(track)).toBeCloseTo(middle(number), 0);
  expect(middle(track)).toBeCloseTo(middle(percent), 0);
  expect(track.x).toBeGreaterThan(number.x + number.width);
  expect(track.x + track.width).toBeLessThan(percent.x);
});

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
