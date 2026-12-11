import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

async function holdPlayback(page, scope) {
  await page.evaluate(scope => {
    window.modeSwitchAnimations = [];
    const observer = new MutationObserver(() => {
      const root = document.documentElement;
      if (root.dataset.motionPhase !== 'playing' || root.dataset.viewTransition !== scope) return;
      window.modeSwitchAnimations = document.getAnimations().filter(animation =>
        /^(workbench-slide-|motion-view-|theme-circle-reveal)/.test(animation.animationName ?? '') ||
        animation.effect.target?.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]'));
      for (const animation of window.modeSwitchAnimations) { animation.pause(); animation.currentTime = 40; }
      observer.disconnect();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase'] });
  }, scope);
}

async function motionState(page) {
  // Observe a rendered preference change, including cancellation events and
  // completion microtasks. Do not wait out a 400/600ms animation to pass.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.evaluate(() => ({
    hosts: document.querySelectorAll('[data-motion-outgoing]').length,
    phase: document.documentElement.dataset.motionPhase,
    motion: document.getAnimations().filter(animation =>
      /^(workbench-slide-|motion-view-|theme-circle-reveal)/.test(animation.animationName ?? '') ||
      animation.effect.target?.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]'))
      .map(animation => ({ name: animation.animationName, state: animation.playState })),
  }));
}

async function clickActual(page, locator) {
  const box = await locator.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test('a live OS reduce-motion change clears every outgoing surface and leaves editable inputs usable', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'Changes a running standard animation to the OS reduced setting.');
  const observations = [];
  for (const scope of ['navigation', 'shared-axis', 'theme']) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    if (scope === 'theme') await page.goto('/yunqi/birth');
    else await loadCurrent(page);
    await waitForAnimations(page);
    const trigger = scope === 'theme' ? page.locator('[data-theme-toggle]')
      : page.getByRole('link', { name: scope === 'navigation' ? '先天对照' : '指定时点', exact: true });
    await trigger.scrollIntoViewIfNeeded();
    await waitForAnimations(page);
    await holdPlayback(page, scope);
    await trigger.click();
    await page.waitForFunction(() => window.modeSwitchAnimations.length > 0);
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(scope === 'shared-axis' ? 2 : 1);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'reduced');
    const state = await motionState(page);
    observations.push({ scope, ...state });
    await testInfo.attach(`live-os-motion-change-${scope}`, { body: JSON.stringify(state, null, 2), contentType: 'application/json' });
    expect.soft(state.hosts, `${scope}: outgoing copy removed after OS reduction`).toBe(0);
    expect.soft(state.phase, `${scope}: motion lifecycle completed after OS reduction`).toBeUndefined();
    expect.soft(state.motion, `${scope}: no paused/running decorative animation survives`).toEqual([]);
    const field = page.getByRole('textbox', { name: scope === 'shared-axis' ? '年' : '年龄', exact: true });
    const value = scope === 'shared-axis' ? '2025' : '32';
    await clickActual(page, field);
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+A');
    await page.keyboard.type(value);
    await expect(field).toHaveValue(value);
    await page.evaluate(() => window.modeSwitchAnimations.forEach(animation => {
      if (animation.playState === 'paused') animation.play();
    }));
  }
  await testInfo.attach('live-os-motion-change', { body: JSON.stringify(observations, null, 2), contentType: 'application/json' });
});

test('choosing Off with a real mouse during a return slide ends the whole motion and preserves navigation', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'Changes a running standard animation through the actual motion setting.');
  await page.setViewportSize({ width: 400, height: 860 });
  await loadCurrent(page);
  const settings = page.locator('.motion-settings');
  await settings.locator('summary').click();
  await waitForAnimations(page);
  const off = settings.getByRole('radio', { name: '关闭', exact: true });
  await expect(off).toBeInViewport();
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.click();
  await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
  await waitForAnimations(page);
  await holdPlayback(page, 'shared-axis');
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.waitForFunction(() => window.modeSwitchAnimations.length === 2);
  await expect(off).toBeInViewport();
  await clickActual(page, off);
  await expect(off).toBeChecked();
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'off');
  const state = await motionState(page);
  await testInfo.attach('live-off-motion-change', { body: JSON.stringify(state, null, 2), contentType: 'application/json' });
  expect.soft(state.hosts, 'Off removes the outgoing copy immediately').toBe(0);
  expect.soft(state.phase, 'Off completes the transition lifecycle without waiting for its duration').toBeUndefined();
  expect.soft(state.motion, 'Off cancels the live slide as well as the outgoing copy').toEqual([]);
  await clickActual(page, entry);
  await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
  const year = page.getByRole('textbox', { name: '年', exact: true });
  await clickActual(page, year);
  await expect(year).toBeFocused();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('2025');
  await expect(year).toHaveValue('2025');
});
