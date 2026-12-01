import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

test('page and theme transitions can interrupt each other without losing either action', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'This case interrupts two running native snapshots.');
  await loadCurrent(page);
  await waitForAnimations(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();

  // Dispatch the second input from the first real snapshot's ready promise. This
  // deterministically exercises interruption even on a slow compositor.
  async function interrupt(first, second) {
    return page.evaluate(async ([first, second]) => {
      const original = document.startViewTransition;
      const seen = [];
      document.startViewTransition = function (...args) {
        const transition = original.apply(this, args);
        seen.push(transition);
        return transition;
      };
      try {
        document.querySelector(first).click();
        await seen[0].ready;
        document.querySelector(second).click();
        await Promise.all(seen.map(transition => transition.finished));
        return seen.length;
      } finally {
        document.startViewTransition = original;
      }
    }, [first, second]);
  }
  const theme = '[data-theme-toggle]';
  expect(await interrupt(theme, '.current-more a[href="/yunqi/calculate"]')).toBe(2);
  await expect(page.getByRole('heading', { name: '指定时点分析' })).toBeVisible();
  await expect(page.locator(theme)).toHaveAttribute('aria-pressed', 'true');
  expect(await interrupt('.panel-shell__drilldown button', theme)).toBe(2);
  await expect(entry).toBeVisible();
  await expect(page.locator(theme)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => page.evaluate(() => {
    const { viewTransition, navigationDirection, themeReveal } = document.documentElement.dataset;
    return [viewTransition, navigationDirection, themeReveal].filter(Boolean);
  })).toEqual([]);
});

for (const input of ['mouse', 'keyboard']) {
  test(`two ${input} theme activations return to the initial palette`, async ({ page, motionMode }) => {
    await loadCurrent(page);
    const button = page.locator('[data-theme-toggle]');
    let activate;
    if (input === 'mouse') {
      const rect = await button.boundingBox();
      activate = () => page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    } else {
      await button.focus();
      activate = () => page.keyboard.press('Enter');
    }
    await activate();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await button.evaluate((node, type) => {
      document.addEventListener(type, event => { if (event.isTrusted) node.dataset.scopeAtInput = document.documentElement.dataset.themeReveal ?? 'direct'; }, { capture: true, once: true });
    }, input === 'mouse' ? 'pointerdown' : 'keydown');
    await activate();
    await expect(button).toHaveAttribute('data-scope-at-input', motionMode === 'full' ? 'dark' : 'direct');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-reveal');
    await expect(button).toBeFocused();
  });
}

test('a pointer held across reveal completion activates only when pressed and released on the theme button', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'This case holds the pointer across a native snapshot.');
  await loadCurrent(page);
  const button = page.locator('[data-theme-toggle]');
  const rect = await button.boundingBox();
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  const outside = x - rect.width;
  for (const [down, up, expected] of [[outside, x, true], [x, outside, false], [x, x, false]]) {
    const initial = await button.getAttribute('aria-pressed');
    await page.mouse.click(x, y);
    await expect(button).not.toHaveAttribute('aria-pressed', initial);
    await page.mouse.move(down, y);
    await page.mouse.down();
    await expect(page.locator('html')).toHaveAttribute('data-theme-reveal');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-reveal');
    await page.mouse.move(up, y);
    await page.mouse.up();
    await expect(button).toHaveAttribute('aria-pressed', String(expected));
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-reveal');
  }
});

test('real pointer input follows the visible link and edits the year during successive transitions', async ({ page, motionMode }) => {
  test.skip(motionMode !== 'full', 'Samples controls midway through two native animations.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();
  await waitForAnimations(page);
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = update => {
      const transition = start(update);
      window.midTransition = transition.ready.then(() => {
        for (const animation of document.getAnimations()) {
          if (animation.animationName === 'theme-circle-reveal' || animation.animationName?.startsWith('workbench-slide-')) {
            animation.pause();
            animation.currentTime = 240;
          }
        }
      });
      return transition;
    };
    window.presses = [];
    document.addEventListener('pointerdown', event => {
      const target = event.target.closest('input, a');
      window.presses.push({ trusted: event.isTrusted, target: target?.pathname ?? target?.getAttribute('aria-label'),
        scope: document.documentElement.dataset.viewTransition });
    }, true);
  });
  // Locator.click would wait for stability and miss the defect. Hit exactly the
  // painted control, with a real mouse and the browser's normal default actions.
  async function clickVisible(control) {
    const { x, y, width, height } = await control.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
  }
  try {
    await page.locator('[data-theme-toggle]').click();
    await page.evaluate(() => window.midTransition);
    await clickVisible(entry);
    const year = page.getByRole('textbox', { name: '年', exact: true });
    await expect(year).toBeVisible();
    await page.evaluate(() => window.midTransition);
    await clickVisible(year);
    await expect(year).toBeFocused();
    await page.keyboard.type('2025');
    await expect(year).toHaveValue('2025');
    await expect(page.getByRole('textbox', { name: '月', exact: true })).toBeFocused();
    expect(await page.evaluate(() => window.presses.slice(-2))).toEqual([
      { trusted: true, target: '/yunqi/calculate', scope: 'theme' },
      { trusted: true, target: '年', scope: 'slide-fade' },
    ]);
  } finally {
    await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'paused').forEach(a => a.play()));
  }
});
