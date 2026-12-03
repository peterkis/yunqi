import AxeBuilder from '@axe-core/playwright';
import { expectTextContrast } from './visual-assertions.mjs';
import { test, expect, waitForAnimations } from './fixtures.mjs';
import { expectFusionLoops } from './fusion-motion-helpers.mjs';

const currentRoot = page => page.locator('.current-overview');
const modes = page => page.getByRole('combobox', { name: '观感方案', exact: true });
const ringHit = (page, kind, index) => page.locator(`.fusion-ring-hit[data-kind="${kind}"][data-index="${index}"]`);
const surface = (page, id) => page.locator(`.fusion-surface[data-atmosphere-binding="${id}"]`);

// Every success scenario replays an unmodified calculation from the owned real
// Service and adapter. This only chooses the scenario's authoritative time.
async function calculatedCurrent(page, readTime) {
  await page.route('**/api/v1/yunqi/learning/current', async route => {
    const response = await route.fetch({
      url: new URL('/api/v1/yunqi/learning/calculate', route.request().url()).href,
      method: 'POST',
      postData: { dateTime: readTime() },
    });
    expect(response.status()).toBe(200);
    await route.fulfill({ response });
  });
}

async function readCurrent(page, navigate = () => page.goto('/yunqi/current')) {
  const pending = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/learning/current'));
  await navigate();
  const response = await pending;
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  await expect(currentRoot(page)).toBeVisible();
  await expect(modes(page)).toBeVisible();
  return data;
}

async function loadAtmosphere(page, dateTime = '2026-11-23T09:44:00+08:00') {
  await calculatedCurrent(page, () => dateTime);
  return readCurrent(page);
}

async function tabTo(page, target) {
  for (let index = 0; index < 80; index += 1) {
    if (await target.evaluate(node => node === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'The actual Tab sequence reaches the target').toBeFocused();
}

async function expectApiFacts(page, data) {
  const annual = page.locator('.current-annual-grid');
  await expect(annual).toContainText(`${data.facts.suiYun.element}运${data.facts.suiYun.state}`);
  await expect(annual).toContainText(data.facts.sixQi.sitian);
  await expect(annual).toContainText(data.facts.sixQi.zaiquan);
  const qi = page.getByRole('region', { name: '当步气', exact: true });
  const movement = page.getByRole('region', { name: '当步运', exact: true });
  await expect(qi).toContainText(data.facts.currentStep.name);
  await expect(qi).toContainText(data.facts.currentStep.hostQi);
  await expect(qi).toContainText(data.facts.currentStep.guestQi);
  await expect(movement).toContainText(data.currentMovement.name);
  await expect(movement).toContainText(`${data.currentMovement.host.element}运${data.currentMovement.host.state}`);
  await expect(movement).toContainText(`${data.currentMovement.guest.element}运${data.currentMovement.guest.state}`);
  await expect(page.locator('.current-technical time').first()).toHaveAttribute('datetime', data.facts.input.localTime);
}

async function hoverRing(page, kind, index) {
  const hit = ringHit(page, kind, index);
  const box = await hit.boundingBox();
  const count = kind === 'qi' ? 6 : 5;
  const radius = kind === 'qi' ? 96 : 70;
  const angle = -Math.PI / 2 + (index - 0.5) * 2 * Math.PI / count;
  // The button box spans the canvas, but its clip is an annular sector.
  // Move the real mouse into that sector instead of the center hole.
  await hit.hover({ position: {
    x: (120 + radius * Math.cos(angle)) / 240 * box.width,
    y: (120 + radius * Math.sin(angle)) / 240 * box.height,
  } });
}

async function expectInspection(page, kind, stage) {
  const astrolabe = page.locator('.fusion-astrolabe');
  await expect(astrolabe.locator('.fusion-readout h3')).toHaveText(stage.name);
  const host = kind === 'qi' ? stage.hostQi : `${stage.host.element}运${stage.host.state}`;
  const guest = kind === 'qi' ? stage.guestQi : `${stage.guest.element}运${stage.guest.state}`;
  await expect(astrolabe).toContainText(host);
  await expect(astrolabe).toContainText(guest);
  await expect(astrolabe.locator('.fusion-inspection-caption')).toContainText(
    `${stage.start.localTime.slice(5, 10)} → ${stage.end.localTime.slice(5, 10)}`,
  );
}

async function expectProgress(page, data) {
  await expect(page.locator('.fusion-progress-dot')).toHaveCount(2);
  for (const [kind, stage, ratio, count, radius] of [
    ['qi', data.facts.currentStep, data.facts.currentStepProgress.elapsedRatio, 6, 112],
    ['movement', data.currentMovement, data.currentMovementProgress.elapsedRatio, 5, 80],
  ]) {
    const dot = page.locator(`.fusion-progress-dot[data-kind="${kind}"]`);
    const actual = await dot.evaluate(node => ({
      ratio: Number(node.dataset.progress), x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')),
      rotatingAncestor: Boolean(node.closest('.fusion-orbit')),
    }));
    // Independent geometry oracle: full phase angle, with neither segment-gap
    // insets nor decorative tick rotation changing the supplied elapsed ratio.
    const angle = -Math.PI / 2 + (stage.index - 1 + ratio) * 2 * Math.PI / count;
    expect(actual.ratio).toBe(ratio);
    expect(actual.x).toBeCloseTo(120 + radius * Math.cos(angle), 4);
    expect(actual.y).toBeCloseTo(120 + radius * Math.sin(angle), 4);
    expect(actual.rotatingAncestor, 'Business progress is outside the 120s decorative orbit').toBe(false);
  }
}

async function expectBorderless(locator) {
  const paint = await locator.evaluate(node => {
    const style = getComputedStyle(node);
    return {
      borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
      outline: style.outlineWidth,
    };
  });
  expect(paint.borders).toEqual(['0px', '0px', '0px', '0px']);
  expect(paint.outline).toBe('0px');
}

async function capture(page, testInfo, name) {
  await waitForAnimations(page);
  const path = testInfo.outputPath(`${name}.png`);
  // This is a still composition, not a native-frame or GPU measurement.
  await page.screenshot({ path, animations: 'disabled' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('current atmosphere defaults to the 70% fusion with real progress in both themes', async ({ page, motionMode }, testInfo) => {
  const data = await loadAtmosphere(page);
  const root = currentRoot(page);
  await expect(root).toHaveAttribute('data-fusion-mode', '6');
  await expect(root).toHaveAttribute('data-fusion-amplitude', 'balanced');
  await expect(root).toHaveAttribute('data-fusion-awake', 'true');
  await expect(root).toHaveAttribute('data-fusion-running', String(motionMode === 'full'));
  await expect(modes(page)).toHaveValue('6');
  await expect(page.locator('.fusion-breath')).toHaveCount(2);
  await expect(page.locator('.fusion-orbit')).toHaveCount(1);
  await expect(page.locator('.fusion-solar-tick')).toHaveCount(24);
  await expect(page.locator('.fusion-particle')).toHaveCount(0);
  await expect(page.locator('.fusion-ring-hit')).toHaveCount(11);
  await expect(page.locator('.fusion-care')).toContainText('实时');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    await expectApiFacts(page, data);
    await expectProgress(page, data);
    await expectFusionLoops(page, testInfo, `fusion-default-${theme}`);
    await waitForAnimations(page);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
    if (motionMode === 'off') await capture(page, testInfo, `fusion-${theme}`);
  }
});

test('all seven visual modes and three amplitudes leave the business snapshot intact', async ({ page, motionMode, diagnostics }, testInfo) => {
  const data = await loadAtmosphere(page);
  const requestCount = diagnostics.requests.length;
  let independentBreathOpacity;
  const root = currentRoot(page);
  for (const [mode, breath, orbit, care, particles] of [
    ['0', 0, 0, 0, 0], ['1', 2, 0, 0, 0], ['2', 0, 1, 0, 0],
    ['3', 0, 0, 1, 0], ['4', 0, 0, 0, 20], ['5', 0, 0, 0, 0], ['6', 2, 1, 1, 0],
  ]) {
    await modes(page).selectOption(mode);
    await expect(root).toHaveAttribute('data-fusion-mode', mode);
    await expect(root).toHaveAttribute('data-fusion-running', String(motionMode === 'full' && mode !== '0'));
    await expect(page.locator('.fusion-breath')).toHaveCount(breath);
    await expect(page.locator('.fusion-orbit')).toHaveCount(orbit);
    await expect(page.locator('.fusion-care')).toHaveCount(care);
    await expect(page.locator('.fusion-particle')).toHaveCount(particles);
    await expectApiFacts(page, data);
    await expectFusionLoops(page, testInfo, `fusion-mode-${mode}`);
    if (mode === '1') independentBreathOpacity = await page.locator('.fusion-breath').first().evaluate(node => Number(getComputedStyle(node).opacity));
    if (mode === '6') {
      const fusedOpacity = await page.locator('.fusion-breath').first().evaluate(node => Number(getComputedStyle(node).opacity));
      expect(independentBreathOpacity).toBeGreaterThan(0);
      expect(fusedOpacity / independentBreathOpacity, 'Fusion keeps 70% of the independent breath pigment').toBeCloseTo(0.7, 4);
    }
    if (mode === '0') {
      await expect(page.locator('.current-year-wheel').getByRole('img', { name: /^年轮/ })).toBeVisible();
      await expect(page.locator('.fusion-ring-hit')).toHaveCount(0);
      expect(await page.locator('.current-year-wheel').evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0);
    }
  }
  const amplitude = page.getByRole('radiogroup', { name: '动效幅度', exact: true });
  for (const [name, value] of [['轻柔', 'gentle'], ['适中', 'balanced'], ['鲜明', 'vivid']]) {
    await amplitude.getByRole('radio', { name, exact: true }).click();
    await expect(root).toHaveAttribute('data-fusion-amplitude', value);
    await expect(amplitude.getByRole('radio', { name, exact: true })).toBeChecked();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode);
    await expectApiFacts(page, data);
  }
  expect(diagnostics.requests.length, 'Visual evaluation controls do not query or recompute business facts').toBe(requestCount);
});

test('shichen previews are explicit and returning to live uses the latest service hour', async ({ page, diagnostics }, testInfo) => {
  await page.clock.install();
  let dateTime = '2026-11-23T10:59:59+08:00';
  await calculatedCurrent(page, () => dateTime);
  const initial = await readCurrent(page);
  let count = diagnostics.requests.length;
  for (const mode of ['3', '6']) {
    await modes(page).selectOption(mode);
    for (const branch of ['巳', '午', '申', '亥']) {
      const control = page.getByRole('button', { name: `预览${branch}时`, exact: true });
      await control.click();
      await expect(control).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.fusion-care')).toHaveAttribute('data-preview', 'true');
      await expect(page.locator('.fusion-care')).toContainText(`预览`);
      await expect(page.locator('.fusion-care')).toContainText(`${branch}时`);
      await expectApiFacts(page, initial);
    }
    expect(diagnostics.requests.length, 'Preview controls do not fetch or rewrite business facts').toBe(count);
    await readCurrent(page, () => page.getByRole('button', { name: '实时', exact: true }).click());
    await expect(page.locator('.fusion-care')).toContainText('实时');
    await expect(page.locator('.fusion-care')).toContainText('巳时');
    count += 1;
    expect(diagnostics.requests.length, 'Returning to live refreshes one authoritative snapshot').toBe(count);
  }
  await page.getByRole('button', { name: '预览亥时', exact: true }).click();
  dateTime = '2026-11-23T11:00:00+08:00';
  // No polling-clock advance: the live action itself must cross the service hour.
  const immediate = await readCurrent(page, () => page.getByRole('button', { name: '实时', exact: true }).click());
  await expect(page.locator('.fusion-care')).toContainText('实时 · 午时');
  await expectApiFacts(page, immediate);
  await expectProgress(page, immediate);

  await page.getByRole('button', { name: '预览亥时', exact: true }).click();
  dateTime = '2026-11-23T15:00:00+08:00';
  const refreshed = await readCurrent(page, () => page.clock.fastForward(60_000));
  await expect(page.locator('.fusion-care')).toContainText('亥时');
  await readCurrent(page, () => page.getByRole('button', { name: '实时', exact: true }).click());
  await expect(page.locator('.fusion-care')).toContainText('申时');
  await expect(page.locator('.fusion-care')).not.toContainText('预览');
  await expectApiFacts(page, refreshed);
  await expectFusionLoops(page, testInfo, 'fusion-shichen-live-restored');
});

test('all eleven ring segments read real annual data across different years', async ({ page }, testInfo) => {
  let dateTime = '2024-05-23T10:00:00+08:00';
  await calculatedCurrent(page, () => dateTime);
  const snapshots = [];
  for (const time of ['2024-05-23T10:00:00+08:00', '2026-11-23T10:00:00+08:00', '2030-08-01T10:00:00+08:00']) {
    dateTime = time;
    const data = await readCurrent(page);
    snapshots.push({ time, year: data.facts.year, qi: data.facts.currentStep.index, movement: data.currentMovement.index });
    await expectApiFacts(page, data);
    await expectProgress(page, data);
    for (const [kind, stages] of [['qi', data.facts.sixQi.steps], ['movement', data.movements]]) {
      for (const stage of stages) {
        const hit = ringHit(page, kind, stage.index);
        await expect(hit).toHaveAttribute('type', 'button');
        await expect(hit).toHaveAccessibleName(new RegExp(`^${kind === 'qi' ? '六气' : '五运'} · `));
        await hoverRing(page, kind, stage.index);
        await expectInspection(page, kind, stage);
      }
    }
    const ids = await page.locator('[data-atmosphere-binding]').evaluateAll(nodes => nodes.map(node => node.dataset.atmosphereBinding));
    expect(ids.length).toBeGreaterThan(11);
    expect(ids.every(id => id.startsWith(`year:${data.facts.year}:`))).toBe(true);
  }
  await testInfo.attach('fusion-real-service-years', { body: JSON.stringify(snapshots, null, 2), contentType: 'application/json' });
});

test('ring keyboard inspection has one Tab entry, all eleven steps, wrapping and an Escape return', async ({ page }) => {
  const data = await loadAtmosphere(page);
  const entry = page.locator('.fusion-ring-hit[tabindex="0"]');
  await expect(entry).toHaveCount(1);
  await page.locator('#workbench-content').focus();
  await tabTo(page, entry);
  await page.keyboard.press('Home');
  await expect(ringHit(page, 'qi', 1)).toBeFocused();
  await expectInspection(page, 'qi', data.facts.sixQi.steps[0]);
  await page.keyboard.press('ArrowRight');
  await expect(ringHit(page, 'qi', 2)).toBeFocused();
  await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
  await page.keyboard.press('End');
  await expect(ringHit(page, 'movement', 5)).toBeFocused();
  await expectInspection(page, 'movement', data.movements[4]);
  await page.keyboard.press('ArrowRight');
  await expect(ringHit(page, 'qi', 1)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(ringHit(page, 'movement', 5)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.fusion-astrolabe')).toBeFocused();
  await expect(page.locator('.fusion-readout')).toHaveCount(0);
  await expect(page.locator('.current-year-heading')).toContainText(data.facts.stemBranch.ganzhi);
  await expect(page.locator('.current-year-heading')).toBeVisible();
  await expect(entry).toHaveCount(1);
});

test('mouse and keyboard resonance follow entity ownership and restore the keyboard source on pointer leave', async ({ page }) => {
  const data = await loadAtmosphere(page);
  await modes(page).selectOption('5');
  const prefix = `year:${data.facts.year}:`;
  const annual = surface(page, prefix + 'annual:movement');
  const relation = surface(page, prefix + 'relation:annual');
  const zaiquan = surface(page, prefix + 'annual:zaiquan');
  const wheel = surface(page, prefix + 'wheel');
  await annual.hover();
  await expect(annual).toHaveAttribute('data-resonance', 'related');
  await expect(relation).toHaveAttribute('data-resonance', 'related');
  await expect(wheel).toHaveAttribute('data-resonance', 'related');
  await expect(zaiquan).toHaveAttribute('data-resonance', 'quiet');
  await zaiquan.hover();
  await expect(zaiquan).toHaveAttribute('data-resonance', 'related');
  await expect(ringHit(page, 'qi', 6)).toHaveAttribute('data-resonance', 'related');
  await expect(annual).toHaveAttribute('data-resonance', 'quiet');
  await page.mouse.move(1, 1);
  await page.locator('#workbench-content').focus();
  await tabTo(page, annual);
  await expect(annual).toBeFocused();
  await expect(annual).toHaveAttribute('data-resonance', 'related');
  await expectBorderless(annual);
  await zaiquan.hover();
  await expect(annual).toHaveAttribute('data-resonance', 'quiet');
  await page.mouse.move(1, 1);
  await expect(annual).toHaveAttribute('data-resonance', 'related');
  await expect(relation).toHaveAttribute('data-resonance', 'related');
  await expect(zaiquan).toHaveAttribute('data-resonance', 'quiet');
});

test('amplitude changes actual pointer tilt without moving the hit box or changing global motion', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'Pointer tilt is intentionally disabled in reduced/off; their static state is covered in the mode matrix.');
  const data = await loadAtmosphere(page);
  await modes(page).selectOption('5');
  const tile = surface(page, `year:${data.facts.year}:annual:movement`);
  const amplitude = page.getByRole('radiogroup', { name: '动效幅度', exact: true });
  const samples = [];
  for (const name of ['轻柔', '适中', '鲜明']) {
    await page.mouse.move(1, 1);
    await amplitude.getByRole('radio', { name, exact: true }).click();
    await tile.scrollIntoViewIfNeeded();
    const before = await tile.boundingBox();
    await page.mouse.move(before.x + before.width * 0.8, before.y + before.height * 0.25);
    await expect(tile).toHaveAttribute('data-pointer-active', 'true');
    await expect.poll(() => tile.evaluate(node => Math.abs(parseFloat(node.style.getPropertyValue('--fusion-tilt-y')) || 0))).toBeGreaterThan(0);
    const sample = await tile.evaluate(node => ({
      x: parseFloat(node.style.getPropertyValue('--fusion-tilt-x')),
      y: parseFloat(node.style.getPropertyValue('--fusion-tilt-y')),
    }));
    samples.push({ name, ...sample });
    expect(await tile.boundingBox(), 'Only the visual child tilts; the native hit target stays still').toEqual(before);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
  }
  expect(Math.abs(samples[0].y)).toBeLessThan(Math.abs(samples[1].y));
  expect(Math.abs(samples[1].y)).toBeLessThan(Math.abs(samples[2].y));
  await page.mouse.move(1, 1);
  await expect(tile).not.toHaveAttribute('data-pointer-active', 'true');
  await expect.poll(() => tile.evaluate(node => node.style.getPropertyValue('--fusion-tilt-y'))).toBe('');
  await testInfo.attach('fusion-pointer-amplitudes', { body: JSON.stringify(samples, null, 2), contentType: 'application/json' });
});

test('route, collapse, simulated blur and simulated hidden states suspend decorative work and live queries', async ({ page, motionMode, diagnostics }, testInfo) => {
  testInfo.annotations.push({ type: 'scope', description: 'Browser blur/visibility events are synthetic lifecycle checks, not native Windows focus evidence.' });
  await page.clock.install();
  await loadAtmosphere(page);
  const root = currentRoot(page);
  await page.getByRole('link', { name: '先天对照', exact: true }).click();
  await expect(root).toBeHidden();
  await expect(root).toHaveAttribute('data-fusion-awake', 'false');
  await expectFusionLoops(page, testInfo, 'fusion-route-hidden');
  await page.getByRole('link', { name: '当下运气', exact: true }).click();
  await expect(root).toBeVisible();
  await expect(root).toHaveAttribute('data-fusion-awake', 'true');
  await page.getByRole('button', { name: '收起为贴顶刘海', exact: true }).click();
  await expect(root).toHaveAttribute('data-fusion-awake', 'false');
  const compact = page.getByRole('button', { name: /^速览运气通/ });
  await expect(compact).toBeVisible();
  await expectFusionLoops(page, testInfo, 'fusion-collapsed');
  await compact.press('Enter');
  await page.getByRole('button', { name: /^展开运气通/ }).click();
  await expect(root).toHaveAttribute('data-fusion-awake', 'true');
  await modes(page).selectOption('4');
  await expect(page.locator('.fusion-particle')).toHaveCount(20);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(root).toHaveAttribute('data-fusion-awake', 'false');
  await expect(root).toHaveAttribute('data-fusion-running', 'false');
  await expectFusionLoops(page, testInfo, 'fusion-simulated-blur');
  const before = diagnostics.requests.filter(item => item.url.endsWith('/learning/current')).length;
  await page.clock.fastForward(120_000);
  expect(diagnostics.requests.filter(item => item.url.endsWith('/learning/current')).length).toBe(before);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(root).toHaveAttribute('data-fusion-awake', 'true');
  await expect(root).toHaveAttribute('data-fusion-running', String(motionMode === 'full'));
  await expectFusionLoops(page, testInfo, 'fusion-focus-restored');
  try {
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(root).toHaveAttribute('data-fusion-awake', 'false');
    await expectFusionLoops(page, testInfo, 'fusion-simulated-document-hidden');
  } finally {
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
  }
  await expect(root).toHaveAttribute('data-fusion-awake', 'true');
  await modes(page).selectOption('6');
  await expect(page.locator('.fusion-particle')).toHaveCount(0);
  await expectFusionLoops(page, testInfo, 'fusion-awake-restored');
});

test('real phase boundary starts at zero without a decorative marker inset', async ({ page }, testInfo) => {
  let dateTime = '2026-11-23T10:00:00+08:00';
  await calculatedCurrent(page, () => dateTime);
  const initial = await readCurrent(page);
  dateTime = initial.facts.currentStep.start.localTime;
  const boundary = await readCurrent(page, () => page.reload());
  expect(boundary.facts.input.localTime).toBe(dateTime);
  expect(boundary.facts.currentStepProgress.elapsedRatio).toBe(0);
  await expectProgress(page, boundary);
  await testInfo.attach('fusion-real-phase-boundary', {
    body: JSON.stringify({ requested: dateTime, actual: boundary.facts.input.localTime, progress: boundary.facts.currentStepProgress }, null, 2),
    contentType: 'application/json',
  });
});

test('boundary injection: exact zero and one ratios keep full phase endpoint geometry', async ({ page }, testInfo) => {
  testInfo.annotations.push({ type: 'boundary injection', description: 'Only the two elapsedRatio fields are replaced in a real Service response; these synthetic endpoints are not calendar correctness evidence.' });
  let ratio = 0;
  await page.route('**/api/v1/yunqi/learning/current', async route => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const json = await response.json();
    json.data.facts.currentStepProgress.elapsedRatio = ratio;
    json.data.currentMovementProgress.elapsedRatio = ratio;
    await route.fulfill({ response, json });
  });
  for (const value of [0, 1]) {
    ratio = value;
    const data = await readCurrent(page);
    await expectProgress(page, data);
  }
});

test('forced colors retains borderless keyboard focus through visible text decoration', async ({ page }, testInfo) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await loadAtmosphere(page);
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'off');
  const entry = page.locator('.fusion-ring-hit[tabindex="0"]');
  await page.locator('#workbench-content').focus();
  await tabTo(page, entry);
  await expect(entry).toBeFocused();
  await expectBorderless(entry);
  await expect(page.locator('.fusion-readout h3')).toHaveCSS('text-decoration-line', 'underline');
  const caption = page.locator('.fusion-inspection-caption > span').first();
  await expect(caption).toHaveCSS('text-decoration-line', 'underline');
  await expectFusionLoops(page, testInfo, 'fusion-forced-colors');
  await waitForAnimations(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
  await capture(page, testInfo, 'fusion-forced-colors-focus');
});

test('keyboard takes ring ownership from a stationary pointer and Escape restores the center', async ({ page }) => {
  const data = await loadAtmosphere(page);
  const annual = page.locator('.fusion-annual-value').first();
  await annual.hover();
  await page.locator('#workbench-content').focus();
  await tabTo(page, page.locator('.fusion-ring-hit[tabindex="0"]'));
  await page.keyboard.press('Home');
  await expectInspection(page, 'qi', data.facts.sixQi.steps[0]);
  await expect(page.locator('.fusion-readout h3')).toHaveCSS('text-decoration-line', 'underline');
  await page.keyboard.press('ArrowRight');
  await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
  await hoverRing(page, 'qi', 1);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.press('ArrowRight');
  await expect(ringHit(page, 'qi', 2)).toBeFocused();
  await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.fusion-astrolabe')).toBeFocused();
  await expect(page.locator('.fusion-readout')).toHaveCount(0);
  await expect(page.locator('.current-year-heading h3')).toHaveCSS('text-decoration-line', 'underline');
});

test('focused current cards resolve fresh real service entities after qi and movement changes', async ({ page }) => {
  await page.clock.install();
  let dateTime = '2026-05-01T10:00:00+08:00';
  await calculatedCurrent(page, () => dateTime);
  const first = await readCurrent(page);
  const qi = page.getByRole('region', { name: '当步气', exact: true });
  await qi.focus();
  dateTime = '2026-09-01T10:00:00+08:00';
  const second = await readCurrent(page, () => page.clock.fastForward(60_000));
  expect(second.facts.currentStep.index).not.toBe(first.facts.currentStep.index);
  await expect(qi).toBeFocused();
  await expectInspection(page, 'qi', second.facts.currentStep);
  const movement = page.getByRole('region', { name: '当步运', exact: true });
  await movement.focus();
  dateTime = '2026-12-02T10:00:00+08:00';
  const third = await readCurrent(page, () => page.clock.fastForward(60_000));
  expect(third.currentMovement.index).not.toBe(second.currentMovement.index);
  await expect(movement).toBeFocused();
  await expectInspection(page, 'movement', third.currentMovement);
});

test('dark resonance and ring readouts retain readable metadata in every active surface', async ({ page }, testInfo) => {
  await loadAtmosphere(page);
  await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
  for (const state of ['annual', 'current', 'ring']) {
    if (state === 'annual') await page.locator('.fusion-annual-value').first().hover();
    if (state === 'current') await page.getByRole('region', { name: '当步气', exact: true }).hover();
    if (state === 'ring') await hoverRing(page, 'qi', 1);
    await waitForAnimations(page);
    if (state === 'annual') await expectTextContrast(page.locator('.fusion-annual-value').first().locator('dt'), '.fusion-surface__body');
    if (state === 'current') await expectTextContrast(page.getByRole('region', { name: '当步气', exact: true }).locator('.current-meta').first(), '.fusion-surface__body');
    if (state === 'ring') await expectTextContrast(page.locator('.fusion-readout > span'), '.ds-info-card');
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    await testInfo.attach('dark-active-' + state, { body: JSON.stringify(scan), contentType: 'application/json' });
    expect(scan.violations).toEqual([]);
  }
});

test('resonance shadows use each current surface pigment instead of the inherited default pigment', async ({ page }) => {
  await loadAtmosphere(page);
  const samples = [];
  for (const tile of await page.locator('.fusion-annual-value').all()) {
    await tile.hover();
    await waitForAnimations(page);
    samples.push(await tile.evaluate(node => ({
      pigment: getComputedStyle(node).getPropertyValue('--fusion-pigment'),
      shadow: getComputedStyle(node.querySelector('.fusion-surface__body')).boxShadow,
    })));
  }
  expect(new Set(samples.map(sample => sample.pigment)).size).toBeGreaterThan(1);
  expect(samples.every(sample => sample.shadow !== 'none')).toBe(true);
  expect(new Set(samples.map(sample => sample.shadow)).size).toBe(new Set(samples.map(sample => sample.pigment)).size);
});


test('the first same-leaf mouse move restores resonance after simulated window sleep', async ({ page, motionMode }, testInfo) => {
  testInfo.annotations.push({ type: 'scope', description: 'Window blur/focus are synthetic (isTrusted=false); mouse movement uses real browser input. Native Windows focus is validated separately.' });
  const data = await loadAtmosphere(page);
  const root = currentRoot(page);
  const tile = surface(page, `year:${data.facts.year}:annual:movement`);
  await tile.scrollIntoViewIfNeeded();
  await waitForAnimations(page);
  const text = await tile.locator('.ds-element > span:last-child').boundingBox();
  expect(text).not.toBeNull();
  const point = { x: text.x + text.width * 0.6, y: text.y + text.height / 2 };
  await page.mouse.move(0, 0);
  await page.mouse.move(point.x, point.y);
  await expect(tile).toHaveAttribute('data-resonance', 'related');
  if (motionMode === 'full') await expect(tile).toHaveAttribute('data-pointer-active', 'true');
  else await expect(tile).not.toHaveAttribute('data-pointer-active');
  await waitForAnimations(page);
  await page.evaluate(point => {
    const leaf = document.elementFromPoint(point.x, point.y);
    const pointer = [], lifecycle = [];
    const recordPointer = event => pointer.push({ type: event.type, trusted: event.isTrusted, sameLeaf: event.target === leaf, x: event.clientX, y: event.clientY });
    const recordLifecycle = event => lifecycle.push({ type: event.type, trusted: event.isTrusted, actualHasFocus: document.hasFocus(), hidden: document.hidden });
    const pointerTypes = ['pointerenter', 'pointerover', 'pointerleave', 'pointerout', 'pointermove'];
    for (const type of pointerTypes) document.addEventListener(type, recordPointer, true);
    for (const type of ['blur', 'focus']) window.addEventListener(type, recordLifecycle);
    window.__fusionResume = { leaf, pointer, lifecycle, point,
      restore() {
        for (const type of pointerTypes) document.removeEventListener(type, recordPointer, true);
        for (const type of ['blur', 'focus']) window.removeEventListener(type, recordLifecycle);
      },
    };
  }, point);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(root).toHaveAttribute('data-fusion-awake', 'false');
    await expect(tile).not.toHaveAttribute('data-resonance');
    await expect(tile).not.toHaveAttribute('data-pointer-active');
    const response = page.waitForResponse(item => item.url().endsWith('/learning/current'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await response).status()).toBe(200);
    await expect(root).toHaveAttribute('data-fusion-awake', 'true');
    await waitForAnimations(page);
    expect(await page.evaluate(() => {
      const { leaf, point } = window.__fusionResume;
      return leaf.isConnected && document.elementFromPoint(point.x, point.y) === leaf &&
        document.elementFromPoint(point.x + 1, point.y) === leaf;
    }), 'Focus restoration preserves the same leaf under both adjacent pixels').toBe(true);

    await page.mouse.move(point.x + 1, point.y);
    await expect(tile).toHaveAttribute('data-resonance', 'related');
    if (motionMode === 'full') await expect(tile).toHaveAttribute('data-pointer-active', 'true');
    else await expect(tile).not.toHaveAttribute('data-pointer-active');
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', motionMode);
    const events = await page.evaluate(() => ({
      pointer: window.__fusionResume.pointer, lifecycle: window.__fusionResume.lifecycle,
      sameLeaf: document.elementFromPoint(window.__fusionResume.point.x + 1, window.__fusionResume.point.y) === window.__fusionResume.leaf,
    }));
    expect(events.sameLeaf).toBe(true);
    expect(events.pointer.filter(event => event.type !== 'pointermove'), 'No new enter/over/out/leave may repair ownership for this regression').toEqual([]);
    expect(events.pointer.length).toBeGreaterThan(0);
    expect(events.pointer.every(event => event.trusted && event.sameLeaf)).toBe(true);
    expect(events.lifecycle.map(({ type, trusted }) => ({ type, trusted }))).toEqual([
      { type: 'blur', trusted: false }, { type: 'focus', trusted: false },
    ]);
    await expectFusionLoops(page, testInfo, 'fusion-same-leaf-resume');
  } finally {
    const evidence = await tile.evaluate(node => ({
      point: window.__fusionResume.point,
      lifecycle: window.__fusionResume.lifecycle, pointer: window.__fusionResume.pointer,
      pointerActive: node.dataset.pointerActive ?? null, resonance: node.dataset.resonance ?? null,
      actualHasFocus: document.hasFocus(), hidden: document.hidden,
      variables: Object.fromEntries(['pointer-x', 'pointer-y', 'tilt-x', 'tilt-y'].map(name => [name, node.style.getPropertyValue('--fusion-' + name)])),
      reactCommits: null, reactCommitAvailability: 'unavailable; no React profiler hook is installed in this browser regression',
    }));
    await testInfo.attach('fusion-same-leaf-resume', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    await page.evaluate(() => window.__fusionResume.restore());
  }
});
