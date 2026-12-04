import { test, expect, loadCurrent } from './fixtures.mjs';

const offer = { slotId: '2026-12-04T11', localTime: '2026-12-04T11:04:00+08:00' };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const listeners = new Map();
    const state = { frames: [], claims: 0, holdFirstFrame: false, release: null, offer: null };
    window.testNotchCare = {
      state,
      signal(kind) { for (const listener of listeners.get('notch-care') ?? []) listener({ payload: kind }); },
    };
    window.__TAURI__ = {
      core: {
        async invoke(command, args) {
          switch (command) {
            case 'calculate': {
              const { path, method, body } = args.request;
              const response = await fetch(path, {
                method, body: body === undefined ? undefined : JSON.stringify(body),
                headers: body === undefined ? undefined : { 'content-type': 'application/json' },
              });
              return { status: response.status, data: await response.json() };
            }
            case 'set_notch_frame':
              state.frames.push(args.frame);
              if (state.holdFirstFrame) {
                state.holdFirstFrame = false;
                await new Promise(resolve => { state.release = resolve; });
              }
              return true;
            case 'claim_notch_care':
              state.claims++;
              return state.offer;
            case 'window_pin': return false;
            case 'update_status': return { version: null, digest: null, scheduled: false, failed: false };
            default: return undefined;
          }
        },
      },
      event: {
        async listen(name, handler) {
          if (!listeners.has(name)) listeners.set(name, new Set());
          const handlers = listeners.get(name);
          handlers.add(handler);
          return () => handlers.delete(handler);
        },
      },
    };
  });
});

async function collapse(page) {
  await page.getByRole('button', { name: '收起为贴顶刘海', exact: true }).click();
  await page.mouse.move(10, 300);
  const button = page.locator('.yqt-notch');
  await expect(button).toHaveAttribute('data-state', 'compact');
  await expect(button).toHaveAttribute('data-motion-phase', 'settled');
  await expect.poll(() => page.evaluate(() => window.testNotchCare.state.claims)).toBeGreaterThan(0);
  return button;
}

async function signal(page, kind, available = null, holdFirstFrame = false) {
  await page.evaluate(({ kind, available, holdFirstFrame }) => {
    const { state, signal } = window.testNotchCare;
    state.offer = available;
    state.holdFirstFrame = holdFirstFrame;
    signal(kind);
  }, { kind, available, holdFirstFrame });
}

test('a native care offer keeps the notch 36px high until it returns to the original summary', async ({ page, motionMode }, testInfo) => {
  await page.clock.install();
  await loadCurrent(page);
  await signal(page, 'ready', offer);
  await expect(page.locator('.fusion-care, .yqt-notch__care')).toHaveCount(0);
  expect(await page.evaluate(() => window.testNotchCare.state.claims)).toBe(0);
  await signal(page, 'ready');
  const button = await collapse(page);
  const original = await button.boundingBox();
  const care = button.locator('.yqt-notch__care');
  await signal(page, 'ready', offer, true);
  await expect(button).toHaveAttribute('data-state', 'care');
  await expect.poll(() => page.evaluate(() => Boolean(window.testNotchCare.state.release))).toBe(true);
  expect((await button.boundingBox()).width).toBeCloseTo(original.width, 2);
  await expect(care).toHaveCSS('opacity', '0');
  await expect(button.locator('.yqt-notch__compact')).toHaveCSS('opacity', '1');

  await page.evaluate(() => window.testNotchCare.state.release());
  await expect(button).toHaveAttribute('data-motion-phase', 'settled');
  await expect(care).toHaveCSS('opacity', '1');
  const open = await button.boundingBox();
  expect(open.width).toBeCloseTo(372, 2);
  expect(open.height).toBe(original.height);
  expect(open.x + open.width / 2).toBeCloseTo(original.x + original.width / 2, 1);
  await expect(button).toHaveAccessibleDescription(/午时 11:00–13:00 午间若方便，休息片刻。/);
  await expect(care.locator('.yqt-notch__hint')).toBeHidden();
  await button.focus();
  await button.evaluate(node => node.blur());
  await expect(button).toHaveAttribute('data-state', 'care');
  const frames = await page.evaluate(() => window.testNotchCare.state.frames);
  expect(frames.length).toBeGreaterThanOrEqual(motionMode === 'full' ? 4 : 2);
  for (const { shape, settledCompact, shadowAlpha } of frames) {
    expect(shape.height).toBe(36);
    expect(shape.radius).toBe(18);
    expect(shape.points[0]).toEqual([-7, 0]);
    expect(shape.points[1]).toEqual([shape.width + 7, 0]);
    expect(settledCompact).toBe(false);
    expect(shadowAlpha).toBe(0);
  }
  expect(frames.at(-1)).toMatchObject({ commit: true, shape: { width: 372 } });
  await testInfo.attach('desktop-shichen-care', {
    body: await page.screenshot(), contentType: 'image/png',
  });

  await page.mouse.move(open.x + open.width / 2, open.y + 18);
  await expect(care.locator('.yqt-notch__hint')).toBeVisible();
  await page.clock.fastForward(7000);
  await expect(button).toHaveAttribute('data-state', 'care');
  await page.mouse.move(10, 300);
  await page.clock.fastForward(7000);
  await expect(button).toHaveAttribute('data-state', 'compact');
  await expect(button).toHaveAttribute('data-motion-phase', 'settled');
  await expect(care).toBeEmpty();
  expect((await button.boundingBox()).width).toBeCloseTo(original.width, 2);
  await expect(button.locator('.yqt-notch__compact')).toHaveCSS('opacity', '1');
});

test('dismisses a care offer with Escape or host cancellation and restores the original page on activation', async ({ page }) => {
  await loadCurrent(page);
  const button = await collapse(page);
  await signal(page, 'ready', offer);
  await expect(button).toHaveAttribute('data-state', 'care');
  await button.press('Escape');
  await expect(button).toHaveAttribute('data-state', 'compact');
  await expect(button).toHaveAttribute('data-motion-phase', 'settled');

  const next = { slotId: '2026-12-04T13', localTime: '2026-12-04T13:03:00+08:00' };
  await signal(page, 'ready', next);
  await expect(button).toHaveAttribute('data-state', 'care');
  await signal(page, 'cancel');
  await expect(button).toHaveAttribute('data-state', 'compact');
  await expect(button).toHaveAttribute('data-motion-phase', 'settled');

  await signal(page, 'ready', { slotId: '2026-12-04T15', localTime: '2026-12-04T15:03:00+08:00' });
  await expect(button).toHaveAttribute('data-state', 'care');
  await expect(button).toHaveAccessibleName('展开运气通');
  await button.press('Enter');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('button', { name: '收起为贴顶刘海', exact: true })).toBeFocused();
  await expect(page).toHaveURL(/\/yunqi\/current(?:\?motion=off)?$/);
});
