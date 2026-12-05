import { test, expect, loadCurrent } from './fixtures.mjs';
import geometry from '../../desktop/verify-window-geometry.cjs';
import leaseFixture from '../../desktop/window-verification-lease.fixture.cjs';

const offer = { slotId: '2026-12-04T11', localTime: '2026-12-04T11:04:00+08:00' };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const listeners = new Map();
    const state = { frames: [], claims: 0, panelChanges: [], holdFirstFrame: false, release: null, offer: null };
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
            case 'set_collapsed':
              state.panelChanges.push(args.collapsed);
              if (!args.collapsed && state.refuseRestore) throw Error('Native panel restore failed');
              return;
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

async function careVerifier(page) {
  await page.evaluate(() => {
    const { state } = window.testNotchCare;
    state.owner = 42;
    window.__TAURI_INTERNALS__ = {
      async invoke(command) {
        if (command !== 'notch_care_snapshot') throw Error('Unexpected verification command');
        return { processId: state.owner };
      },
    };
  });
  const tickets = leaseFixture.recordingHostTickets(42);
  return (op, run = 'initial', target = page) => {
    if (op === 'begin-run') tickets.issue(run);
    return geometry.runWindowCheck([op, '--care-owner-pid=42', '--watch-run=' + run], (_op, visit) => visit(target), tickets.replay);
  };
}

test('a later care acceptance run reopens the same collapsed workbench only after its owner returns', async ({ page }) => {
  await loadCurrent(page);
  const check = await careVerifier(page);
  const panelChanges = () => page.evaluate(() => window.testNotchCare.state.panelChanges);
  await check('begin-run');
  await check('care-ready');
  expect(await panelChanges()).toEqual([]);
  await check('collapse');
  await page.mouse.move(10, 300);
  const notch = page.locator('.yqt-notch');

  // The first attempt loses its page after collapse. Cleanup must also refuse it.
  await page.evaluate(() => { window.testNotchCare.state.owner = 99; });
  for (const op of ['care-watch', 'expand', 'care-ready', 'begin-run']) {
    await expect(check(op)).rejects.toMatchObject({ exitCode: 86 });
  }
  await expect(notch).toHaveAttribute('data-state', 'compact');
  expect(await page.evaluate(() => window.nativeCareInput)).toBeUndefined();
  expect(await panelChanges()).toEqual([true]);

  // The next attempt uses the same retained panel and can prepare its own watcher.
  await page.evaluate(() => { window.testNotchCare.state.owner = 42; });
  await check('begin-run', 'next');
  await check('care-ready', 'next');
  await expect(page.getByRole('region', { name: '当步运', exact: true })).toBeVisible();
  await check('care-ready', 'next');
  expect(await panelChanges()).toEqual([true, false]);
  await check('collapse', 'next');
  await check('care-watch', 'next');
  expect(await page.evaluate(() => Array.isArray(window.nativeCareInput))).toBe(true);
  expect(await panelChanges()).toEqual([true, false, true]);
});

test('care readiness rechecks the owner between notch activations and propagates an owned restore failure', async ({ page }) => {
  await loadCurrent(page);
  const check = await careVerifier(page);
  const notch = await collapse(page);
  await check('begin-run');
  await notch.evaluate(button => button.addEventListener('click', () => {
    window.testNotchCare.state.owner = 99;
  }, { once: true }));
  await expect(check('care-ready')).rejects.toMatchObject({ exitCode: 86 });
  await expect(notch).toHaveAttribute('data-state', 'preview');
  expect(await page.evaluate(() => window.testNotchCare.state.panelChanges)).toEqual([true]);

  await page.evaluate(() => {
    Object.assign(window.testNotchCare.state, { owner: 42, refuseRestore: true });
  });
  await Promise.all([
    expect(check('care-ready')).rejects.not.toMatchObject({ exitCode: 86 }),
    expect(notch).toHaveAttribute('data-error', 'true'),
  ]);
  await expect(page.getByRole('region', { name: '当步运', exact: true })).toBeHidden();
  expect(await page.evaluate(() => window.testNotchCare.state.panelChanges)).toEqual([true, false]);
});

test('observer cleanup on a retained page is bound to its owner and run', async ({ page }) => {
  await loadCurrent(page);
  const check = await careVerifier(page);
  await check('begin-run', 'first');
  await check('watch-viewport', 'first');
  await check('care-watch', 'first');
  const firstLog = await page.evaluateHandle(() => window.nativeCareInput);
  try {
    await page.evaluate(() => { window.testNotchCare.state.owner = 99; });
    await expect(check('care-unwatch', 'first')).rejects.toMatchObject({ exitCode: 86 });
    expect(await firstLog.evaluate(log => log === window.nativeCareInput)).toBe(true);
    await page.evaluate(() => { window.testNotchCare.state.owner = 42; });
    await check('begin-run', 'second');
    await check('care-ready', 'second');
    await check('watch-viewport', 'second');
    await check('care-watch', 'second');
    await check('care-unwatch', 'first');
    const delta = await firstLog.evaluate(old => {
      const current = window.nativeCareInput;
      const a = old.length, b = current.length;
      window.dispatchEvent(new PointerEvent('pointermove'));
      return [old.length - a, current.length - b];
    });
    expect(delta).toEqual([0, 1]);
    await check('check-viewport', 'second');
    expect(await page.evaluate(() => window.nativeCareInput)).toBeUndefined();
  } finally { await firstLog.dispose(); }
});

for (const delayedButton of ['速览运气通', '展开运气通']) {
  test(`a superseded restore waiting for ${delayedButton} cannot operate the next run`, async ({ page }) => {
    await loadCurrent(page);
    const check = await careVerifier(page);
    await check('begin-run', 'old');
    await check('collapse', 'old');
    await page.mouse.move(10, 300);
    const waiting = Promise.withResolvers();
    const resume = Promise.withResolvers();
    // Pause the old connection's actionability wait. All DOM and keyboard actions use the real page.
    const oldPage = {
      evaluateHandle: (...args) => page.evaluateHandle(...args),
      locator: (...args) => page.locator(...args),
      getByRole(role, options) {
        const button = page.getByRole(role, options);
        if (!options.name.test?.(delayedButton)) return button;
        return new Proxy(button, { get(target, key) {
          if (key === 'waitFor') return async () => {
            await target.waitFor();
            waiting.resolve();
            await resume.promise;
          };
          return Reflect.get(target, key);
        } });
      },
    };
    const old = check('expand','old',oldPage);
    const rejected = expect(old).rejects.toMatchObject({exitCode: 86});
    try {
      await waiting.promise;
      await check('begin-run', 'new');
      await check('watch-viewport', 'new');
      await check('care-watch', 'new');
      const snapshot = () => page.evaluate(() => ({
        panel: [...window.testNotchCare.state.panelChanges],
        state: document.querySelector('.yqt-notch')?.dataset.state,
        events: [...window.nativeCareInput],
      }));
      const before = await snapshot();
      resume.resolve();
      await rejected;
      for (const op of ['expand','watch-viewport','care-watch','collapse','standard-motion','begin-run']) {
        await expect(check(op, 'old')).rejects.toMatchObject({exitCode: 86});
      }
      await check('end-run', 'old');
      expect(await snapshot()).toEqual(before);
      await check('check-viewport', 'new');
      await check('end-run', 'new');
      expect(await page.evaluate(() => window.nativeCareInput)).toBeUndefined();
    } finally { resume.resolve(); }
  });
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
