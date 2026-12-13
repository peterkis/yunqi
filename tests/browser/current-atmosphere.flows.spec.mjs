import AxeBuilder from '@axe-core/playwright';
import { expectTextContrast } from './visual-assertions.mjs';
import { test, expect, waitForAnimations } from './fixtures.mjs';
import { expectFusionLoops, fusionLoopRules, readFusionLoopSnapshot } from './fusion-motion-helpers.mjs';
import { routeBirthClock } from './test-clock.mjs';

const currentRoot = page => page.locator('.current-overview');
const sector = (page, kind, index) => page.locator('[data-ring="' + kind + '"] > [data-index="' + index + '"]');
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
  await expect(page.locator('.fusion-ring-hit')).toHaveCount(11);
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
  const radius = kind === 'qi' ? 84.5 : 61.4;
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
  const tooltip = astrolabe.getByRole('tooltip');
  await expect(tooltip.locator('.fusion-dial-tooltip__phase')).toHaveText(stage.name);
  const host = kind === 'qi' ? stage.hostQi : `${stage.host.element}运${stage.host.state}`;
  const guest = kind === 'qi' ? stage.guestQi : `${stage.guest.element}运${stage.guest.state}`;
  await expect(tooltip).toContainText(host);
  await expect(tooltip).toContainText(guest);
  const [start, end] = kind === 'qi' ? [stage.startTerm, stage.endTerm] : [stage.startLabel, stage.endLabel];
  await expect(tooltip).toContainText(start + ' → ' + end);
  await expect(astrolabe.locator('.current-year-heading')).toBeVisible();
}

async function expectProgress(page, data) {
  await expect(page.locator('.fusion-progress-dot')).toHaveCount(2);
  for (const [kind, stage, ratio, count, radius] of [
    ['qi', data.facts.currentStep, data.facts.currentStepProgress.elapsedRatio, 6, 99.25],
    ['movement', data.currentMovement, data.currentMovementProgress.elapsedRatio, 5, 70.6],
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
    if (await dot.isVisible()) {
      const offset = await dot.evaluate(marker => {
        const point = marker.getBoundingClientRect();
        const pulse = marker.parentElement.querySelector('.fusion-progress-pulse').getBoundingClientRect();
        return Math.hypot(point.x + point.width / 2 - pulse.x - pulse.width / 2,
          point.y + point.height / 2 - pulse.y - pulse.height / 2);
      });
      expect(offset, 'The decorative pulse remains centered on the stationary progress dot').toBeLessThan(0.5);
    }
    await expect(page.locator('.fusion-orbit-canvas g[data-kind="' + kind + '"] .fusion-progress-arc')).toHaveCount(ratio === 0 ? 0 : 1);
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
  // Finite effects have settled. Leave the live and paused CSS loops in their current state.
  await page.screenshot({ path, animations: 'allow' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('golden fusion uses the fixed balanced strength and real progress in both themes', async ({ page, motionMode }, testInfo) => {
  const data = await loadAtmosphere(page);
  const root = currentRoot(page);
  await expect(root).toHaveAttribute('data-current-fusion', '');
  await expect(root).toHaveCSS('--fusion-amplitude', '1');
  await expect(root).toHaveAttribute('data-fusion-awake', 'true');
  await expect(root).toHaveAttribute('data-fusion-running', String(motionMode === 'full'));
  await expect(page.getByRole('combobox', { name: '观感方案' })).toHaveCount(0);
  await expect(page.getByRole('radiogroup', { name: '动效幅度' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '时辰天光预览' })).toHaveCount(0);
  await expect(page.locator('.fusion-breath-field, .fusion-breath')).toHaveCount(0);
  await expect(page.locator('.fusion-orbit')).toHaveCount(1);
  await expect(page.locator('.fusion-solar-tick')).toHaveCount(24);
  await expect(page.locator('.fusion-particle')).toHaveCount(0);
  await expect(page.locator('.fusion-ring-hit')).toHaveCount(11);
  await expect(page.locator('.fusion-care, .yqt-notch__care-message')).toHaveCount(0);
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

test('only annual decoration pauses outside the reader and the same loops resume on return', async ({ page, motionMode }, testInfo) => {
  await loadAtmosphere(page);
  const reader = page.getByRole('main');
  const card = page.locator('.current-overview__annual');
  const full = motionMode === 'full';
  await expect(card).toBeInViewport();
  const initial = await expectFusionLoops(page);
  if (full) expect(initial.loops.filter(loop => loop.playState === 'running')).toHaveLength(8);
  const animations = await card.evaluateHandle(node => node.getAnimations({ subtree: true })
    .filter(a => a.effect?.target?.matches('.fusion-loop')));
  try {
    await page.locator('.current-all-stages > summary').click();
    await waitForAnimations(page);
    await reader.evaluate(node => { node.scrollTop = node.scrollHeight; });
    await expect(card).not.toBeInViewport();
    await expect(currentRoot(page)).toHaveAttribute('data-fusion-awake', 'true');
    await expect(currentRoot(page)).toHaveAttribute('data-fusion-running', String(full));
    if (motionMode === 'off') {
      // "animation: none" also resets play-state to its initial value. Verify
      // that off removes the effect itself, including any actual CSSAnimation.
      expect(await card.evaluate(node => Array.from(node.querySelectorAll('.fusion-loop'),
        loop => getComputedStyle(loop).animationName))).toEqual(Array(8).fill('none'));
      expect(await card.evaluate(node => node.getAnimations({ subtree: true })
        .filter(a => a.effect?.target?.matches('.fusion-loop')).length)).toBe(0);
    } else {
      await expect.poll(() => card.evaluate(node => Array.from(node.querySelectorAll('.fusion-loop'),
        loop => getComputedStyle(loop).animationPlayState))).toEqual(Array(8).fill('paused'));
    }
    await expectFusionLoops(page, testInfo, 'annual-outside-reader');
    if (full) {
      const frozen = await animations.evaluate(async loops => {
        await Promise.all(loops.map(loop => loop.ready));
        const times = loops.map(loop => loop.currentTime);
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        return loops.filter((loop, index) => loop.playState === 'paused' && loop.currentTime === times[index]).length;
      });
      expect(frozen).toBe(8);
    }
    await reader.evaluate(node => { node.scrollTop = 0; });
    await expect(card).toBeInViewport();
    if (full) await expect.poll(() => animations.evaluate(loops =>
      loops.filter(loop => loop.playState === 'running' && loop.effect.target.isConnected).length)).toBe(8);
    await expectFusionLoops(page, testInfo, 'annual-inside-reader');
  } finally {
    await animations.dispose();
  }
});

test('the fusion loop oracle rejects swapped animation targets in the real rings', async ({ page }) => {
  await loadAtmosphere(page);
  await waitForAnimations(page);
  await expectFusionLoops(page);
  const mutation = await page.addStyleTag({ content: `
    .fusion-orbit { animation-name: fusion-pulse !important; animation-duration: 2.8s !important; }
    .fusion-progress-pulse, .fusion-live-halo { animation-name: fusion-orbit !important; animation-duration: 120s !important; }
  ` });
  try {
    const snapshot = await page.evaluate(readFusionLoopSnapshot, { rules: fusionLoopRules });
    expect(snapshot.failures).toEqual(expect.arrayContaining([
      ['fusion-pulse', 'fusion-orbit'],
      ['fusion-orbit', 'fusion-progress-pulse'],
      ['fusion-orbit', 'fusion-live-halo'],
    ].map(([name, target]) => expect.objectContaining({
      name, target: expect.stringContaining(target), reason: 'Loop uses an unapproved animation target',
    }))));
    expect(await page.evaluate(readFusionLoopSnapshot, { rules: fusionLoopRules, settledOnly: true })).toBe(false);
  } finally {
    await mutation.evaluate(style => style.remove());
  }
});

test('the annual card breathes in four layers at the specified keyframes and keeps its layout', async ({ page, motionMode }, testInfo) => {
  await loadAtmosphere(page);
  const card = page.locator('.current-overview__annual > .fusion-annual-card');
  const aura = card.locator('.fusion-annual-aura');
  await expect(page.locator('.fusion-annual-aura')).toHaveCount(1);
  await expect(aura).toHaveAttribute('aria-hidden', 'true');
  await expect(aura).toHaveCSS('pointer-events', 'none');
  await expect(aura).toHaveCSS('overflow', 'hidden');
  await expect(aura).toHaveCSS('border-radius', '20px');
  await expect(aura).toHaveCSS('z-index', '-1');
  await expectFusionLoops(page, testInfo, 'annual-breath-loops');

  const frames = await aura.evaluate(element => {
    const card = element.closest('.fusion-annual-card');
    const dial = card.querySelector('.fusion-dial');
    const layout = () => [card, element, dial].map(node => node.getBoundingClientRect().toJSON());
    const layers = [...element.children].map(node => {
      const animation = node.getAnimations().find(value => value instanceof CSSAnimation);
      return { node, animation, name: animation?.animationName ?? 'none', duration: animation?.effect.getTiming().duration ?? 0,
        savedTime: animation?.currentTime, playing: animation?.playState === 'running' };
    });
    for (const { animation } of layers) animation?.pause();
    try {
      const sample = fraction => {
        for (const { animation, duration } of layers) if (animation) animation.currentTime = fraction * duration;
        return { layout: layout(), styles: layers.map(({ node }) => {
          const style = getComputedStyle(node);
          const matrix = new DOMMatrixReadOnly(style.transform);
          return { x: matrix.e, y: matrix.f, scale: matrix.a, opacity: Number(style.opacity) };
        }) };
      };
      return {
        layers: layers.map(({ name, node, duration, animation }) => ({ name, duration,
          background: getComputedStyle(node).backgroundImage, filter: getComputedStyle(node).filter,
          properties: [...new Set((animation?.effect.getKeyframes() ?? []).flatMap(Object.keys))].filter(key =>
            !['offset', 'computedOffset', 'composite', 'easing'].includes(key)).sort() })),
        start: sample(0), midpoint: sample(0.5),
      };
    } finally {
      for (const { animation, savedTime, playing } of layers) {
        if (animation) animation.currentTime = savedTime;
        if (playing) animation.play();
      }
    }
  });
  const activeKeyframes = [
    ['qiBreathPrimary', 10000, 'blur(30px)'], ['qiBreathSecondary', 12600, 'blur(32px)'],
    ['qiBreathCore', 9400, 'blur(18px)'], ['qiBreathReflection', 10000, 'none'],
  ];
  expect(frames.layers.map(layer => [layer.name, layer.duration, layer.filter])).toEqual(motionMode === 'off'
    ? activeKeyframes.map(([, , filter]) => ['none', 0, filter]) : activeKeyframes);
  for (const layer of frames.layers) {
    expect(layer.background).toContain('radial-gradient(');
    expect(layer.properties).toEqual(motionMode === 'off' ? [] : ['opacity', 'transform']);
  }
  expect(frames.start.styles).toEqual([
    { x: -6, y: -4, scale: 0.92, opacity: 0.68 }, { x: 6, y: 6, scale: 1.06, opacity: 0.62 },
    { x: 0, y: 0, scale: 0.94, opacity: 0.6 }, { x: 0, y: 0, scale: 0.94, opacity: 0.6 },
  ]);
  expect(frames.midpoint.styles).toEqual(motionMode === 'off' ? frames.start.styles : [
    { x: 8, y: 6, scale: 1.08, opacity: 1 }, { x: -10, y: -6, scale: 0.91, opacity: 0.96 },
    { x: 0, y: 0, scale: 1.07, opacity: 1 }, { x: 0, y: 0, scale: 1.07, opacity: 1 },
  ]);
  expect(frames.midpoint.layout).toEqual(frames.start.layout);
  expect(frames.start.layout[1], 'The underlay spans the card').toEqual(frames.start.layout[0]);
  await testInfo.attach('annual-breath-keyframes', { body: JSON.stringify(frames, null, 2), contentType: 'application/json' });

  await page.emulateMedia({ contrast: 'more' });
  await expect(aura).toBeHidden();
  await expectFusionLoops(page, testInfo, 'annual-breath-high-contrast');
});

test('skylight follows real snapshots across Beijing time-of-day boundaries without a care strip', async ({ page }, testInfo) => {
  await page.clock.install();
  let dateTime = '2026-11-23T10:59:59+08:00';
  await calculatedCurrent(page, () => dateTime);
  let data = await readCurrent(page);
  const root = currentRoot(page);
  const shell = page.locator('#yunqi-panel');
  const daylight = shell.locator('main > [data-panel-tint]');
  const header = shell.locator(':scope > .ds-panel-header');
  const painted = new Set();
  for (const [hour, tint] of [
    ['10:59:59', 'morning'], ['11:00:00', 'noon'],
    ['15:00:00', 'afternoon'], ['21:00:00', 'night'],
  ]) {
    const nextTime = '2026-11-23T' + hour + '+08:00';
    if (dateTime !== nextTime) {
      dateTime = nextTime;
      data = await readCurrent(page, () => page.clock.fastForward(60_000));
    }
    expect(data.facts.input.localTime).toBe(nextTime);
    await expect(daylight).toHaveAttribute('data-panel-tint', tint);
    await expect(root.locator('.fusion-care')).toHaveCount(0);
    const sky = await root.evaluate((node, tint) => getComputedStyle(node).getPropertyValue('--fusion-sky-' + tint).trim(), tint);
    await expect(shell).toHaveCSS('--fusion-panel-sky', sky);
    await expect(header).toHaveCSS('background-image', 'none');
    await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const background = await shell.evaluate(node => getComputedStyle(node).backgroundImage);
    expect(background).toMatch(/^radial-gradient\((?:ellipse )?110% 28% at /);
    painted.add(background);
    await expectApiFacts(page, data);
    await expectProgress(page, data);
  }
  expect(painted.size).toBe(4);
  await expectFusionLoops(page, testInfo, 'fusion-live-circadian');
});

test('a direct birth classics entry stays query-free while foreground time advances', async ({ page, diagnostics }) => {
  await page.clock.install();
  await page.goto('/yunqi/birth/classics');
  await expect(page.getByText('本页尚无出生对照，请先填写出生资料。')).toBeVisible();
  const businessRequests = () => diagnostics.requests.filter(request =>
    new URL(request.url).pathname.startsWith('/api/v1/'));
  expect(businessRequests()).toHaveLength(0);
  await page.clock.fastForward(120_000);
  expect(businessRequests()).toHaveLength(0);

  // The input route still acquires the reference date when actually opened.
  const reference = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/current'));
  await page.getByRole('button', { name: '返回出生输入' }).click();
  expect((await reference).status()).toBe(200);
  await expect(page.getByRole('textbox', { name: '年龄', exact: true })).toBeVisible();
  expect(businessRequests().filter(request => request.url.endsWith('/api/v1/yunqi/current'))).toHaveLength(1);
});

test('birth skylight keeps its reference clock when an earlier teaching response arrives late', async ({ page }) => {
  const earlier = '2026-12-04T10:59:59+08:00';
  const current = '2026-12-04T11:00:00+08:00';
  await routeBirthClock(page, { current });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let fetched;
  const ready = new Promise(resolve => { fetched = resolve; });
  await page.route('**/api/v1/yunqi/learning/current', async route => {
    const response = await route.fetch({
      url: new URL('/api/v1/yunqi/learning/calculate', route.request().url()).href,
      method: 'POST',
      postData: { dateTime: earlier },
    });
    expect(response.status()).toBe(200);
    fetched((await response.json()).data.facts.input.localTime);
    await gate;
    await route.fulfill({ response });
  });
  try {
    await page.goto('/yunqi/current');
    expect(await ready).toBe(earlier);
    const reference = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/current'));
    await page.getByRole('link', { name: '先天对照', exact: true }).click();
    expect((await (await reference).json()).data.input.localTime).toBe(current);
    const daylight = page.getByRole('main').locator(':scope > [data-panel-tint]');
    await expect(daylight).toHaveAttribute('data-panel-tint', 'noon');
    release();
    // Wait for the retained current view to render the delayed real payload.
    // A response event alone precedes React's cache notification and is too early.
    await expect(page.locator('.current-technical time').first()).toHaveAttribute('datetime', earlier);
    await expect(daylight).toHaveAttribute('data-panel-tint', 'noon');
  } finally {
    release();
  }
});

test('all three tabs share the live Beijing skylight across the title and content', async ({ page, diagnostics }) => {
  await page.clock.install();
  const clock = { current: '2026-11-23T10:59:59+08:00' };
  await routeBirthClock(page, clock);
  await calculatedCurrent(page, () => clock.current);
  const shell = page.locator('#yunqi-panel');
  const header = shell.locator(':scope > .ds-panel-header');
  const main = page.getByRole('main');
  async function backdrop(tint) {
    await expect(main.locator('[data-panel-tint]')).toHaveAttribute('data-panel-tint', tint);
    await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(main).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    return shell.evaluate(element => getComputedStyle(element).backgroundImage);
  }

  await page.goto('/yunqi/birth');
  const morning = await backdrop('morning');
  expect(diagnostics.requests.filter(request => request.url.endsWith('/api/v1/yunqi/current'))).toHaveLength(1);
  await page.getByRole('radio', { name: '按出生年份' }).click();
  await page.getByRole('textbox', { name: '年', exact: true }).fill('1990');
  await page.getByRole('button', { name: '仅按年份对照' }).click();
  await expect(page.getByRole('button', { name: '开始体质测评' })).toBeVisible();
  clock.current = '2026-11-23T11:00:00+08:00';
  const refreshed = page.waitForResponse(response => response.url().endsWith('/api/v1/yunqi/current'));
  await page.clock.fastForward(60_000);
  expect((await (await refreshed).json()).data.input.localTime).toBe(clock.current);
  const noon = await backdrop('noon');
  expect(noon).not.toBe(morning);
  expect(diagnostics.requests.filter(request => request.url.endsWith('/learning/current'))).toHaveLength(0);

  await page.getByRole('button', { name: '开始体质测评' }).click();
  await expect(page.getByRole('radio', { name: '男性量表' })).toBeVisible();
  expect(await backdrop('noon')).toBe(noon);
  await page.getByRole('link', { name: '当下运气' }).click();
  await expect(page.locator('.fusion-care')).toHaveCount(0);
  expect(await backdrop('noon')).toBe(noon);
  await page.goto('/yunqi/constitution');
  expect(await backdrop('noon')).toBe(noon);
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
  await expect(page.locator('.fusion-dial-tooltip')).toHaveCount(0);
  await expect(page.locator('.current-year-heading')).toContainText(data.facts.stemBranch.ganzhi);
  await expect(page.locator('.current-year-heading')).toBeVisible();
  await expect(entry).toHaveCount(1);
});

test('a focused ring button keeps its node and keyboard reading across the Dahan refresh', async ({ page }) => {
  await page.clock.install();
  let dateTime = '2026-01-19T12:00:00+08:00';
  await calculatedCurrent(page, () => dateTime);
  const before = await readCurrent(page);
  await page.locator('#workbench-content').focus();
  await tabTo(page, page.locator('.fusion-ring-hit[tabindex="0"]'));
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  const hit = ringHit(page, 'movement', 4);
  await expect(hit).toBeFocused();
  await expectInspection(page, 'movement', before.movements[3]);
  const node = await hit.elementHandle();

  dateTime = before.facts.sixQi.steps.at(-1).end.localTime;
  const after = await readCurrent(page, () => page.clock.fastForward(60_000));
  expect(after.facts.year).toBe(before.facts.year + 1);
  expect(after.facts.sixQi.steps[0].start.localTime).toBe(dateTime);
  await expect(hit).toHaveAttribute('data-atmosphere-binding', `year:${after.facts.year}:movement:4`);
  await expect(hit).toBeFocused();
  expect(await hit.evaluate((current, original) => current === original, node)).toBe(true);
  await expectInspection(page, 'movement', after.movements[3]);

  await page.keyboard.press('ArrowRight');
  await expect(ringHit(page, 'movement', 5)).toBeFocused();
  await expectInspection(page, 'movement', after.movements[4]);
  await expect(page.locator('.fusion-ring-hit[tabindex="0"]')).toHaveCount(1);
});

test('mouse and keyboard resonance follow entity ownership and restore the keyboard source on pointer leave', async ({ page }) => {
  const data = await loadAtmosphere(page);
  const prefix = `year:${data.facts.year}:`;
  const annual = surface(page, prefix + 'annual:movement');
  const relation = surface(page, prefix + 'relation:annual');
  const zaiquan = surface(page, prefix + 'annual:zaiquan');
  await annual.hover();
  await expect(annual).toHaveAttribute('data-resonance', 'related');
  await expect(relation).toHaveAttribute('data-resonance', 'quiet');
  await expect(page.locator('[data-ring="movement"] > [data-emphasis="related"]')).toHaveCount(5);
  await expect(zaiquan).toHaveAttribute('data-resonance', 'quiet');
  await zaiquan.hover();
  await expect(zaiquan).toHaveAttribute('data-resonance', 'related');
  await expect(sector(page, 'qi', 6)).toHaveAttribute('data-emphasis', 'related');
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
  await expect(relation).toHaveAttribute('data-resonance', 'quiet');
  await expect(zaiquan).toHaveAttribute('data-resonance', 'quiet');
});

test('golden reference states keep the dial center, fade in the pill tooltip and link the annual card', async ({ page, motionMode }, testInfo) => {
  const data = await loadAtmosphere(page);
  const annual = page.locator('.current-overview__annual');
  const center = annual.locator('.current-year-heading');
  const centerPosition = await center.boundingBox();
  const tooltip = annual.getByRole('tooltip');
  await capture(page, testInfo, 'golden-rest');
  await page.evaluate(() => {
    window.fusionTooltipFade = null;
    document.addEventListener('transitionrun', event => {
      if (event.propertyName !== 'opacity' || !event.target.matches('.fusion-dial-tooltip')) return;
      const fade = event.target.getAnimations().find(animation => animation.transitionProperty === 'opacity');
      if (!fade) return;
      const frames = fade.effect.getKeyframes();
      window.fusionTooltipFade = { from: frames[0].opacity, to: frames.at(-1).opacity, duration: fade.effect.getTiming().duration };
    });
  });
  await hoverRing(page, 'qi', 2);
  await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
  if (motionMode === 'off') {
    await expect(tooltip).toHaveCSS('transition-duration', '0s');
  } else {
    await expect.poll(() => page.evaluate(() => window.fusionTooltipFade))
      .toEqual({ from: '0', to: '1', duration: motionMode === 'full' ? 180 : 120 });
  }
  await expect(tooltip).toHaveCSS('opacity', '1');
  await expect(tooltip).toHaveCSS('border-top-left-radius', '999px');
  await expect(annual.locator('.fusion-surface[data-resonance]')).toHaveCount(0);
  await expect(tooltip).toHaveCSS('background-color', 'rgb(48, 62, 55)');
  expect(await center.boundingBox()).toEqual(centerPosition);
  const bubblePosition = await tooltip.boundingBox();
  expect(bubblePosition.y + bubblePosition.height).toBeLessThan(centerPosition.y + centerPosition.height / 2);
  await tooltip.hover();
  await expect(tooltip).toBeVisible();
  await capture(page, testInfo, 'golden-ring-tooltip');
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);

  const sitian = surface(page, 'year:' + data.facts.year + ':annual:sitian');
  const tilePosition = await sitian.boundingBox();
  await sitian.hover();
  await expect(sitian).toHaveAttribute('data-resonance', 'related');
  await expect(annual.locator('.fusion-inspection-caption')).toHaveText('三之气司天位 · ' + data.facts.sixQi.sitian);
  await expect(annual.locator('.fusion-annual-relation')).toHaveAttribute('data-resonance', 'quiet');
  await expect(sector(page, 'qi', 3)).toHaveAttribute('data-emphasis', 'warm');
  await expect(sector(page, 'qi', 3).locator('.fusion-sector__shape')).toHaveCSS('fill', 'rgb(199, 93, 73)');
  await expect(sector(page, 'qi', 2)).toHaveAttribute('data-emphasis', 'quiet');
  expect(await sitian.boundingBox()).toEqual(tilePosition);
  expect(await center.boundingBox()).toEqual(centerPosition);
  await capture(page, testInfo, 'golden-sitian-resonance');
  await page.mouse.move(1, 1);
  await page.setViewportSize({ width: 400, height: 640 });
  const wheel = annual.locator('.current-year-wheel');
  await expect(wheel).toHaveCSS('width', '160px');
  await expect(wheel).toHaveCSS('height', '160px');
  const dial = await wheel.boundingBox();
  const title = await center.getByRole('heading').boundingBox();
  expect(title.x + title.width / 2).toBeCloseTo(dial.x + dial.width / 2, 0);
  await hoverRing(page, 'qi', 2);
  await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
});

for (const input of ['pointer', 'keyboard']) {
  test(`annual relation keeps its yearly endpoints across a movement handover by ${input}`, async ({ page }) => {
    await page.clock.install();
    let dateTime = '2026-11-09T10:00:00+08:00';
    await calculatedCurrent(page, () => dateTime);
    const before = await readCurrent(page);
    const prefix = `year:${before.facts.year}:`;
    const relation = surface(page, prefix + 'relation:annual').and(page.getByRole('group', { name: /^年度关系 · / }));
    const annualFacts = page.getByRole('group', { name: '年度三项', exact: true });
    for (const name of [/^岁运 · /, /^司天 · /, /^在泉 · /]) {
      await expect(annualFacts.getByRole('group', { name })).toBeVisible();
    }
    const movementSectors = page.locator('[data-ring="movement"] > [data-index]');
    if (input === 'pointer') {
      await relation.hover();
    } else {
      await page.locator('#workbench-content').focus();
      await tabTo(page, relation);
      await expect(relation).toBeFocused();
    }

    async function expectAnnualEndpoints() {
      await expect(relation).toHaveAttribute('data-resonance', 'related');
      await expect(surface(page, prefix + 'annual:movement')).toHaveAttribute('data-resonance', 'related');
      await expect(surface(page, prefix + 'annual:sitian')).toHaveAttribute('data-resonance', 'related');
      await expect(surface(page, prefix + 'annual:zaiquan')).toHaveAttribute('data-resonance', 'quiet');
      await expect(sector(page, 'qi', 3)).toHaveAttribute('data-emphasis', /^(warm|related)$/);
      await expect(movementSectors).toHaveCount(5);
      await expect(movementSectors.and(page.locator('[data-emphasis="quiet"]'))).toHaveCount(5);
    }

    await expect(sector(page, 'movement', before.currentMovement.index)).toHaveClass(/is-current/);
    await expectAnnualEndpoints();
    dateTime = '2026-11-13T10:00:00+08:00';
    const after = await readCurrent(page, () => page.clock.fastForward(60_000));
    expect(after.facts.year).toBe(before.facts.year);
    expect(after.currentMovement.index).toBe(before.currentMovement.index + 1);
    await expect(sector(page, 'movement', after.currentMovement.index)).toHaveClass(/is-current/);
    if (input === 'keyboard') await expect(relation).toBeFocused();
    await expectAnnualEndpoints();
  });
}

test('annotated annual metadata and tooltip keep first-line alignment at both panel heights', async ({ page }, testInfo) => {
  const data = await loadAtmosphere(page);
  const annual = page.locator('.current-overview__annual');
  const tooltip = annual.getByRole('tooltip');
  for (const height of [860, 640]) {
    await page.mouse.move(1, 1);
    await page.setViewportSize({ width: 400, height });
    await waitForAnimations(page);
    const alignment = await annual.evaluate(node => {
      const box = selector => node.querySelector(selector).getBoundingClientRect();
      const center = rect => rect.top + rect.height / 2;
      const firstLine = selector => {
        const text = node.querySelector(selector);
        return text.getBoundingClientRect().top + parseFloat(getComputedStyle(text).lineHeight) / 2;
      };
      return {
        icon: Math.abs(center(box('.fusion-live-mark')) - firstLine('.fusion-handover > span:last-child')),
        relation: Math.abs(center(box('.fusion-annual-relation .ds-relation__chip')) - firstLine('.fusion-annual-relation .ds-relation__explanation')),
        left: Math.abs(box('.fusion-annual-relation .ds-relation__chip').left - box('.ds-info-card__label').left),
        room: box('.fusion-annual-relation .ds-relation__chip').top - box('.current-annual-grid').bottom,
      };
    });
    expect(alignment.icon).toBeLessThanOrEqual(0.5);
    expect(alignment.relation).toBeLessThanOrEqual(0.5);
    expect(alignment.left).toBeLessThanOrEqual(0.5);
    expect(alignment.room).toBeGreaterThanOrEqual(12);
    await hoverRing(page, 'qi', 2);
    await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
    for (const value of await tooltip.locator('.ds-element > span:last-child').all()) {
      await expectTextContrast(value, '.fusion-dial-tooltip');
    }
    const dots = tooltip.locator('.ds-element__dot');
    await expect(dots).toHaveCount(2);
    await expect(dots.nth(0)).toHaveClass(/ds-element__dot--fire/);
    await expect(dots.nth(1)).toHaveClass(/ds-element__dot--wood/);
    const paint = await dots.evaluateAll(nodes => nodes.map(dot => getComputedStyle(dot).backgroundColor));
    expect(new Set(paint).size).toBe(2);
    expect(paint).not.toContain('rgba(0, 0, 0, 0)');
    const [context, values] = await tooltip.locator('.fusion-dial-tooltip__group').evaluateAll(nodes => nodes.map(group => {
      const rect = group.getBoundingClientRect();
      return { top: rect.top, center: rect.left + rect.width / 2, width: rect.width, height: rect.height };
    }));
    if (height === 640) {
      expect(values.top).toBeGreaterThanOrEqual(context.top + context.height - 0.5);
      expect(Math.abs(values.center - context.center)).toBeLessThanOrEqual(0.5);
      expect(Math.min(values.width, context.width) / Math.max(values.width, context.width)).toBeGreaterThan(0.6);
      await capture(page, testInfo, 'review-tooltip-short');
    } else {
      expect(Math.abs(values.top - context.top)).toBeLessThanOrEqual(2);
      await capture(page, testInfo, 'review-tooltip-full');
    }
  }
});

test('a two-line dial tooltip fits its longest text group at both panel heights', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 860 });
  const data = await loadAtmosphere(page);
  await page.evaluate(() => document.fonts.ready);
  const tooltip = page.getByRole('tooltip');
  const expectTightPill = async () => {
    await expect(tooltip).toHaveAttribute('data-stacked', '');
    const paddingDifference = await tooltip.evaluate(node => {
      const rowWidths = [...node.querySelectorAll('.fusion-dial-tooltip__group')].map(group => group.getBoundingClientRect().width);
      const padding = parseFloat(getComputedStyle(node).paddingInlineStart) + parseFloat(getComputedStyle(node).paddingInlineEnd);
      return Math.abs(node.getBoundingClientRect().width - Math.max(...rowWidths) - padding);
    });
    expect(paddingDifference).toBeLessThanOrEqual(0.5);
  };

  // Keep the same focused tooltip open while crossing the short-panel breakpoint.
  await ringHit(page, 'qi', 2).focus();
  await expectInspection(page, 'qi', data.facts.sixQi.steps[1]);
  await expect(tooltip).not.toHaveAttribute('data-stacked', '');
  await page.setViewportSize({ width: 400, height: 640 });
  await expectTightPill();
  await page.setViewportSize({ width: 400, height: 860 });
  await expect(tooltip).not.toHaveAttribute('data-stacked', '');

  // The long third five-movement interval already wraps at the normal panel height.
  await hoverRing(page, 'movement', 3);
  await expectInspection(page, 'movement', data.movements[2]);
  await expectTightPill();
  await capture(page, testInfo, 'tight-movement-tooltip');
});

test('tooltip dots align with the painted Chinese labels on one and two lines', async ({ page }, testInfo) => {
  const data = await loadAtmosphere(page);
  await page.evaluate(() => document.fonts.ready);
  const tooltip = page.getByRole('tooltip');
  for (const height of [860, 640]) {
    await page.mouse.move(1, 1);
    await page.setViewportSize({ width: 400, height });
    await hoverRing(page, 'qi', 1);
    await expectInspection(page, 'qi', data.facts.sixQi.steps[0]);
    if (height === 640) await expect(tooltip).toHaveAttribute('data-stacked', '');
    else await expect(tooltip).not.toHaveAttribute('data-stacked', '');
    await waitForAnimations(page);
    const screenshot = await tooltip.screenshot({ scale: 'css', path: testInfo.outputPath(`aligned-tooltip-${height}.png`) });
    const centers = await tooltip.evaluate(async (node, encoded) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + encoded;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const origin = node.getBoundingClientRect();
      const background = getComputedStyle(node).backgroundColor.match(/\d+/g).map(Number);

      function inkCenter(element) {
        const rect = element.getBoundingClientRect();
        const x = Math.round(rect.left - origin.left);
        const y = Math.floor(rect.top - origin.top);
        const width = Math.round(rect.right - origin.left) - x;
        const rows = Math.ceil(rect.bottom - origin.top) - y;
        const pixels = ctx.getImageData(x, y, width, rows).data;
        const inkRows = [];
        for (let offset = 0; offset < pixels.length; offset += 4) {
          const difference = background.reduce((sum, channel, index) => sum + Math.abs(channel - pixels[offset + index]), 0);
          if (difference > 81) inkRows.push(y + Math.floor(offset / 4 / width));
        }
        if (!inkRows.length) throw new Error(`No painted pixels for ${element.outerHTML}`);
        return (inkRows[0] + inkRows.at(-1)) / 2;
      }

      return {
        phase: inkCenter(node.querySelector('.fusion-dial-tooltip__phase')),
        markers: [...node.querySelectorAll('.ds-element__dot')].map(dot => ({
          text: dot.nextElementSibling.textContent,
          dot: inkCenter(dot),
          label: inkCenter(dot.nextElementSibling),
        })),
      };
    }, screenshot.toString('base64'));
    expect(centers.markers).toHaveLength(2);
    for (const { text, dot, label } of centers.markers) {
      expect.soft(Math.abs(dot - label), `${height}px ${text}: dot ${dot}, label ${label}`).toBeLessThanOrEqual(0.5);
      if (height === 860) expect.soft(Math.abs(centers.phase - label), 'Phase and labels share the same row center').toBeLessThanOrEqual(0.5);
    }
  }
});

test('ring hover keeps its tint and tracks adjacent sectors under the tooltip', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  const data = await loadAtmosphere(page);
  const tooltip = page.getByRole('tooltip');
  const dial = await ringHit(page, 'qi', 1).boundingBox();
  const left = dial.x + dial.width * 111 / 240;
  const right = dial.x + dial.width * 129 / 240;
  const top = dial.y + dial.height * 29 / 240;
  await page.mouse.move(right, top);
  await expectInspection(page, 'qi', data.facts.sixQi.steps[0]);
  await waitForAnimations(page);
  const pill = await tooltip.boundingBox();
  expect(left).toBeGreaterThan(pill.x);
  expect(left).toBeLessThan(pill.x + pill.width);
  expect(top).toBeGreaterThan(pill.y);
  expect(top).toBeLessThan(pill.y + pill.height);
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.dataset.index, { x: left, y: top })).toBe('6');

  const outer = sector(page, 'qi', 1);
  await expect(outer).toHaveCSS('filter', 'none');
  await expect(outer.locator('.fusion-sector__shape')).toHaveCSS('fill', 'rgb(186, 198, 192)');
  await page.mouse.move(left, top);
  await expectInspection(page, 'qi', data.facts.currentStep);
  await expect(sector(page, 'qi', 6).locator('.current-wheel-reveal')).toHaveCSS('stroke', 'rgb(29, 66, 54)');
  await expect(outer).toHaveCSS('opacity', '0.62');

  await hoverRing(page, 'movement', 3);
  await expectInspection(page, 'movement', data.movements[2]);
  await expect(sector(page, 'movement', 3).locator('.fusion-sector__shape')).toHaveCSS('fill', 'rgb(207, 223, 235)');
  await expect(outer.locator('.fusion-sector__shape')).toHaveCSS('fill', 'rgb(205, 215, 210)');
  await expect(outer).toHaveCSS('opacity', '1');
  await hoverRing(page, 'movement', 5);
  await expectInspection(page, 'movement', data.currentMovement);
  await expect(sector(page, 'movement', 5).locator('.current-wheel-reveal')).toHaveCSS('stroke', 'rgb(20, 53, 82)');
});

test('ring hover stays on the approach to the tooltip and clears in empty dial space', async ({ page }) => {
  const data = await loadAtmosphere(page);
  const dial = page.locator('.fusion-dial');
  const wheel = await ringHit(page, 'movement', 3).boundingBox();
  const center = { x: wheel.x + wheel.width / 2, y: wheel.y + wheel.height / 2 };
  const corner = { x: wheel.x + 4, y: wheel.y + wheel.height - 4 };
  const tooltip = page.getByRole('tooltip');
  await hoverRing(page, 'movement', 3);
  await expectInspection(page, 'movement', data.movements[2]);
  await waitForAnimations(page);

  // Both points hit the same unbound dial element. Leaving the corridor thus
  // needs to clear the last sector even if no new pointerover fires.
  expect(await dial.evaluate((node, points) => points.every(({ x, y }) =>
    document.elementFromPoint(x, y) === node), [center, corner])).toBe(true);
  await page.mouse.move(center.x, center.y, { steps: 8 });
  await expectInspection(page, 'movement', data.movements[2]);
  await tooltip.hover();
  await expectInspection(page, 'movement', data.movements[2]);
  await page.mouse.move(center.x, center.y);
  await expectInspection(page, 'movement', data.movements[2]);
  await page.mouse.move(corner.x, corner.y);
  await expect(tooltip).toHaveCount(0);
  await expect(dial.locator('.fusion-sector[data-emphasis="inspected"]')).toHaveCount(0);
});

test('tooltip dots use a distinct high-contrast palette in both themes', async ({ page }, testInfo) => {
  await loadAtmosphere(page);
  const tooltip = page.getByRole('tooltip');
  const evidence = {};
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    const colors = new Map();
    for (const [kind, index] of [['qi', 2], ['movement', 3], ['movement', 5]]) {
      await ringHit(page, kind, index).focus();
      await expect(tooltip).toBeVisible();
      for (const dot of await tooltip.locator('.ds-element__dot').all()) {
        const { metal, color, background, shadow } = await dot.evaluate(node => {
          const { color, backgroundColor, boxShadow } = getComputedStyle(node);
          return { metal: node.classList.contains('ds-element__dot--metal'), color, background: backgroundColor, shadow: boxShadow };
        });
        expect(background).toBe(metal ? 'rgba(0, 0, 0, 0)' : color);
        if (metal) expect(shadow).toContain('inset');
        colors.set(color, await expectTextContrast(dot, '.fusion-dial-tooltip'));
      }
    }
    expect(colors.size).toBe(5);
    evidence[theme] = Object.fromEntries(colors);
    await capture(page, testInfo, `tooltip-palette-${theme}`);
  }
  await testInfo.attach('tooltip-dot-contrast', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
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
  await expect(page.locator('.fusion-dial-tooltip__phase')).toHaveCSS('text-decoration-line', 'underline');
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
  await expect(page.locator('.fusion-dial-tooltip__phase')).toHaveCSS('text-decoration-line', 'underline');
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
  await expect(page.locator('.fusion-dial-tooltip')).toHaveCount(0);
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
  await expect(page.locator('.fusion-inspection-caption')).toContainText(second.facts.currentStep.name);
  await expect(sector(page, 'qi', second.facts.currentStep.index)).toHaveAttribute('data-emphasis', /^(warm|related)$/);
  const movement = page.getByRole('region', { name: '当步运', exact: true });
  await movement.focus();
  dateTime = '2026-12-02T10:00:00+08:00';
  const third = await readCurrent(page, () => page.clock.fastForward(60_000));
  expect(third.currentMovement.index).not.toBe(second.currentMovement.index);
  await expect(movement).toBeFocused();
  await expect(page.locator('.fusion-inspection-caption')).toContainText(third.currentMovement.name);
  await expect(sector(page, 'movement', third.currentMovement.index)).toHaveAttribute('data-emphasis', 'related');
});

test('dark resonance and ring readouts retain readable metadata in every active surface', async ({ page }, testInfo) => {
  await loadAtmosphere(page);
  await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
  await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'dark');
  const annual = page.locator('.current-overview__annual > .ds-info-card');
  const period = page.getByRole('region', { name: '当下所处的气与运', exact: true });
  const cardBackground = await period.evaluate(node => getComputedStyle(node).backgroundColor);
  await expect(annual).toHaveCSS('background-color', cardBackground);
  await expect(page.locator('.fusion-progress-dot').first()).toHaveCSS('stroke', cardBackground);
  for (const state of ['annual', 'current', 'ring']) {
    if (state === 'annual') await page.locator('.fusion-annual-value').first().hover();
    if (state === 'current') await page.getByRole('region', { name: '当步气', exact: true }).hover();
    if (state === 'ring') await hoverRing(page, 'qi', 1);
    await waitForAnimations(page);
    if (state === 'annual') await expectTextContrast(page.locator('.fusion-annual-value').first().locator('dt'), '.fusion-surface__body');
    if (state === 'current') await expectTextContrast(page.getByRole('region', { name: '当步气', exact: true }).locator('.current-meta').first(), '.current-period-card');
    if (state === 'ring') await expectTextContrast(page.getByRole('tooltip'));
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    await testInfo.attach('dark-active-' + state, { body: JSON.stringify(scan), contentType: 'application/json' });
    expect(scan.violations).toEqual([]);
  }
});

test('annual outer card has no edge and lower linked columns lift over the same card background', async ({ page, motionMode }, testInfo) => {
  const data = await loadAtmosphere(page);
  const annual = page.locator('.current-overview__annual > .ds-info-card');
  await expect(annual).toHaveCSS('border-width', '0px');
  await expect(annual).toHaveCSS('outline-style', 'none');
  const softShadow = await annual.evaluate(node => getComputedStyle(node).boxShadow);
  expect(softShadow).toMatch(/\b0px 4px 20px -6px$/);
  expect(softShadow).not.toContain('0px 0px 0px');

  const qi = page.getByRole('region', { name: '当步气', exact: true });
  const movement = page.getByRole('region', { name: '当步运', exact: true });
  const qiBody = qi.locator('.fusion-surface__body');
  const movementBody = movement.locator('.fusion-surface__body');
  const transparent = 'rgba(0, 0, 0, 0)';
  for (const body of [qiBody, movementBody]) await expect(body).toHaveCSS('background-color', transparent);

  await qi.hover();
  await expect(qi).toHaveAttribute('data-resonance', 'related');
  await expect(movement).toHaveAttribute('data-resonance', 'quiet');
  for (const body of [qiBody, movementBody]) await expect(body).toHaveCSS('background-color', transparent);
  await expect(qiBody).toHaveCSS('box-shadow', softShadow);
  await expect(qiBody).toHaveCSS('translate', motionMode === 'full' ? '0px -1px' : 'none');
  await expect(movementBody).toHaveCSS('box-shadow', 'none');
  await expect(sector(page, 'qi', data.facts.currentStep.index)).toHaveAttribute('data-emphasis', /^(related|warm)$/);
  const zaiquan = surface(page, 'year:' + data.facts.year + ':annual:zaiquan');
  await expect(zaiquan).toHaveAttribute('data-resonance', 'related');
  await expect(zaiquan.locator('.fusion-surface__body')).toHaveCSS('box-shadow', /0px 0px 0px 1\.5px/);
  if (motionMode === 'off') await capture(page, testInfo, 'period-column-soft-shadow');

  await page.mouse.move(1, 1);
  await page.locator('#workbench-content').focus();
  await tabTo(page, qi);
  await expect(qiBody).toHaveCSS('background-color', transparent);
  await expect(qi.getByRole('heading')).toHaveCSS('text-decoration-line', 'underline');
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
      resonance: node.dataset.resonance ?? null,
      actualHasFocus: document.hasFocus(), hidden: document.hidden,
      reactCommits: null, reactCommitAvailability: 'unavailable; no React profiler hook is installed in this browser regression',
    }));
    await testInfo.attach('fusion-same-leaf-resume', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    await page.evaluate(() => window.__fusionResume.restore());
  }
});
