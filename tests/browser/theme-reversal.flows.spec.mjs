import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';
import { themeClipGeometry } from './motion-helpers.mjs';

async function holdNextReveal(page, time) {
  await page.evaluate(time => {
    window.heldThemeReveal = undefined;
    const observer = new MutationObserver(() => {
      if (document.documentElement.dataset.motionPhase !== 'playing') return;
      const animation = document.getAnimations().find(value => value.animationName === 'theme-circle-reveal');
      if (!animation) return;
      observer.disconnect();
      animation.pause();
      animation.currentTime = time;
      window.heldThemeReveal = animation;
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion-phase', 'data-theme-reveal'] });
  }, time);
}

async function heldFrame(page) {
  await page.waitForFunction(() => window.heldThemeReveal);
  const frame = await page.evaluate(() => {
    const animation = window.heldThemeReveal;
    const clip = getComputedStyle(animation.effect.target).clipPath;
    return { clip, duration: animation.effect.getTiming().duration,
      theme: document.querySelector('.theme-root').dataset.theme };
  });
  return { ...frame, radius: themeClipGeometry(frame.clip).radius };
}

async function holdAnnualAura(page) {
  const animations = await page.locator('.fusion-annual-aura').evaluateHandle(element => {
    const loops = element.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation &&
      /^qiBreath(Primary|Secondary|Core|Reflection)$/.test(animation.animationName));
    for (const animation of loops) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 4;
    }
    return loops;
  });
  await expect.poll(() => animations.evaluate(loops => loops.filter(loop => !loop.pending && loop.playState === 'paused').length)).toBe(4);
  return async () => {
    await animations.evaluate(loops => { for (const loop of loops) loop.play(); });
    await animations.dispose();
  };
}

async function quietThemeClip(page) {
  const card = page.getByRole('region', { name: '当下所处的气与运', exact: true });
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  // Sample the top padding of the period card. The annual card's blurred aura
  // can round differently when composited into the outgoing picture.
  const clip = { x: Math.floor(box.x + box.width - 48), y: Math.ceil(box.y) + 4, width: 16, height: 6 };
  const evidence = await card.evaluate((node, clip) => {
    const overlaps = box => box.width > 0 && box.height > 0 &&
      box.right > clip.x && box.left < clip.x + clip.width &&
      box.bottom > clip.y && box.top < clip.y + clip.height;
    const alpha = color => {
      if (color === 'transparent') return 0;
      const match = color.match(/\/\s*([\d.]+%?)\s*\)$/) ??
        color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+%?)\s*\)$/);
      return match ? Number.parseFloat(match[1]) / (match[1].endsWith('%') ? 100 : 1) : 1;
    };
    const noPseudoPaint = element => ['::before', '::after'].every(pseudo => {
      const style = getComputedStyle(element, pseudo);
      return ['none', 'normal'].includes(style.content) || style.display === 'none' || Number(style.opacity) === 0;
    });
    const transparentPath = target => {
      if (!(target instanceof Element) || !node.contains(target)) return false;
      for (let element = target; element !== node; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (style.backgroundImage !== 'none' || alpha(style.backgroundColor) !== 0 ||
            style.boxShadow !== 'none' || style.filter !== 'none' || style.backdropFilter !== 'none' ||
            style.mixBlendMode !== 'normal' || style.maskImage !== 'none' || Number(style.opacity) !== 1 ||
            ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']
              .some(property => Number.parseFloat(style[property]) > 0) ||
            (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0 && alpha(style.outlineColor) > 0) ||
            !noPseudoPaint(element)) return false;
      }
      return true;
    };
    const text = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent.trim() ||
          !walker.currentNode.parentElement.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      if ([...range.getClientRects()].some(overlaps)) text.push(walker.currentNode.textContent);
    }
    const points = [[clip.x + 1, clip.y + 1], [clip.x + clip.width - 1, clip.y + 1],
      [clip.x + 1, clip.y + clip.height - 1], [clip.x + clip.width - 1, clip.y + clip.height - 1],
      [clip.x + clip.width / 2, clip.y + clip.height / 2]];
    const style = getComputedStyle(node);
    const bounds = node.getBoundingClientRect();
    const grid = node.querySelector('.current-period-grid').getBoundingClientRect();
    const corner = Math.max(...['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']
      .map(property => Number.parseFloat(style[property])));
    const controls = [...node.querySelectorAll('button, a, input, select, textarea, [tabindex], [role="button"], [role="radio"], [role="combobox"], [contenteditable]:not([contenteditable="false"])')]
      .filter(target => overlaps(target.getBoundingClientRect())).map(target => target.getAttribute('aria-label') || target.tagName);
    const movingPaint = node.getAnimations({ subtree: true })
      .filter(animation => animation.playState !== 'finished' && animation.effect?.target instanceof Element &&
        overlaps(animation.effect.target.getBoundingClientRect()))
      .map(animation => animation.animationName || animation.transitionProperty || 'animation');
    return {
      visible: node.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }),
      inside: clip.x >= bounds.left && clip.y >= bounds.top &&
        clip.x + clip.width <= Math.min(bounds.right, innerWidth) &&
        clip.y + clip.height <= Math.min(grid.top, bounds.bottom, innerHeight),
      outsideCorners: Math.min(clip.x - bounds.left, bounds.right - clip.x - clip.width) >= corner,
      backgroundImage: style.backgroundImage,
      opaqueBackground: alpha(style.backgroundColor) === 1 && Number(style.opacity) === 1,
      noCardPseudoPaint: noPseudoPaint(node),
      emptyText: text,
      transparentHitPaths: points.every(([x, y]) => transparentPath(document.elementFromPoint(x, y))),
      controls,
      ambientOverlap: [...node.querySelectorAll('.fusion-loop')]
        .filter(target => overlaps(target.getBoundingClientRect())).map(target => target.className),
      movingPaint,
    };
  }, clip);
  expect(evidence, 'The probe samples the opaque card fill, clear of text, controls and decorative paint').toEqual({
    visible: true, inside: true, outsideCorners: true, backgroundImage: 'none', opaqueBackground: true,
    noCardPseudoPaint: true, emptyText: [], transparentHitPaths: true, controls: [], ambientOverlap: [], movingPaint: [],
  });
  return clip;
}

function expectOldPictureCovers(clip, frame, buttonBox, { covered = true } = {}) {
  const center = { x: buttonBox.x + buttonBox.width / 2, y: buttonBox.y + buttonBox.height / 2 };
  const corners = [[clip.x, clip.y], [clip.x + clip.width, clip.y],
    [clip.x, clip.y + clip.height], [clip.x + clip.width, clip.y + clip.height]];
  const circular = frame.clip.startsWith('circle(');
  if (!circular) expect(frame.clip).toMatch(/^path\(evenodd,/);
  if (circular === covered) {
    expect(Math.max(...corners.map(([x, y]) => Math.hypot(x - center.x, y - center.y))),
      covered ? 'Every probe pixel stays inside the retained old circle' : 'Every probe pixel stays inside the restored live hole').toBeLessThan(frame.radius);
  } else {
    const nearestX = Math.max(clip.x, Math.min(center.x, clip.x + clip.width));
    const nearestY = Math.max(clip.y, Math.min(center.y, clip.y + clip.height));
    expect(Math.hypot(nearestX - center.x, nearestY - center.y),
      covered ? 'Every probe pixel stays outside the newly revealed hole' : 'Every probe pixel stays outside the reversed old circle').toBeGreaterThan(frame.radius);
  }
}

test('the running dark expansion paints both sides of the circle before completing', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'Only standard motion paints intermediate circle frames.');
  await page.setViewportSize({ width: 827, height: 893 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const resumeAura = await holdAnnualAura(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const card = await page.locator('.fusion-annual-card').boundingBox();
  const eyebrow = await page.locator('.fusion-annual-card > .ds-info-card__eyebrow').boundingBox();
  const near = { x: Math.floor(card.x + card.width - 56), y: Math.ceil(card.y + 7), width: 8, height: 4 };
  expect(near.y + near.height).toBeLessThan(eyebrow.y);
  const far = await quietThemeClip(page);
  const clipShot = clip => page.screenshot({ clip });
  const lightNear = await clipShot(near);
  const lightFar = await clipShot(far);
  const cdp = await page.context().newCDPSession(page);
  let inCircle, outsideCircle;
  try {
    await cdp.send('Animation.enable');
    // Slow the document timeline while keeping the CSS animation playing on the renderer.
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.15 });
    await button.click();
    const picture = page.locator('[data-motion-outgoing="theme"] > [data-motion-picture]');
    const sample = () => picture.evaluate(element => {
      const reveal = element.getAnimations().find(animation => animation.animationName === 'theme-circle-reveal');
      return { clip: getComputedStyle(element).clipPath, time: reveal.currentTime, state: reveal.playState };
    });
    await expect.poll(async () => (await sample()).time).toBeGreaterThanOrEqual(280);
    const before = await sample();
    inCircle = await clipShot(near);
    outsideCircle = await clipShot(far);
    const after = await sample();
    expect(before.state).toBe('running');
    expect(after.state).toBe('running');
    expect(after.time).toBeGreaterThan(before.time);
    expectOldPictureCovers(near, { ...before, ...themeClipGeometry(before.clip) }, box, { covered: false });
    expectOldPictureCovers(far, { ...after, ...themeClipGeometry(after.clip) }, box);
    await testInfo.attach('running-theme-paint', { body: JSON.stringify({ near, far, before, after }), contentType: 'application/json' });
    await testInfo.attach('expanded-dark-pixels', { body: inCircle, contentType: 'image/png' });
    await testInfo.attach('retained-light-pixels', { body: outsideCircle, contentType: 'image/png' });
  } finally {
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await cdp.detach();
  }
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  const darkNear = await clipShot(near);
  expect(darkNear.equals(lightNear), 'The inside probe distinguishes both palettes').toBe(false);
  expect(inCircle.equals(darkNear), 'The area inside the growing boundary already shows the dark palette').toBe(true);
  expect(outsideCircle.equals(lightFar), 'The area outside the growing boundary still shows the light palette').toBe(true);
  await resumeAura();
  await waitForAnimations(page);
});

for (const initialTheme of ['light', 'dark']) test(`rapid theme reversal from ${initialTheme} retains the currently revealed circle instead of flashing the committed palette`, async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'This regression observes an interrupted circular reveal.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  if (initialTheme === 'dark') { await click(); await waitForAnimations(page); }
  const clip = await quietThemeClip(page);
  await testInfo.attach('theme-pixel-clip', { body: JSON.stringify(clip), contentType: 'application/json' });
  const initial = await page.screenshot({ clip });
  await testInfo.attach('theme-initial-pixels', { body: initial, contentType: 'image/png' });
  await holdNextReveal(page, 80);
  await click();
  const forward = await heldFrame(page);
  const forwardPixels = await page.screenshot({ clip });
  await testInfo.attach('theme-forward-pixels', { body: forwardPixels, contentType: 'image/png' });
  expectOldPictureCovers(clip, forward, box);
  expect(forwardPixels.equals(initial)).toBe(true);

  await holdNextReveal(page, 10);
  await click();
  const reverse = await heldFrame(page);
  const reversedPixels = await page.screenshot({ clip });
  await testInfo.attach('theme-reversal-frames', { body: JSON.stringify({ forward, reverse }), contentType: 'application/json' });
  await testInfo.attach('theme-before-reverse', { body: forwardPixels, contentType: 'image/png' });
  await testInfo.attach('theme-after-reverse', { body: reversedPixels, contentType: 'image/png' });
  expect(reverse.theme).toBe(initialTheme);
  // The reversed old picture holds the intermediate palette; the initial palette is live.
  expectOldPictureCovers(clip, reverse, box, { covered: false });
  expect(reversedPixels.equals(initial), 'A second real mouse activation must not replace untouched pixels with the committed palette').toBe(true);
  if (initialTheme === 'light') expect(reverse.radius).toBeLessThanOrEqual(forward.radius);
  else expect(reverse.radius).toBeGreaterThanOrEqual(forward.radius);
  await page.evaluate(() => window.heldThemeReveal.play());
  await waitForAnimations(page);
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  await expect(button).toHaveAttribute('aria-pressed', String(initialTheme === 'dark'));
});

test('successive theme reversals start at the exact visible boundary on every activation', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'This regression observes interrupted circular reveals.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await holdNextReveal(page, 200); await click();
  let previous = await heldFrame(page);
  const sequence = [previous];
  for (const next of ['light', 'dark', 'light', 'dark']) {
    await holdNextReveal(page, 0); await click();
    const start = await heldFrame(page);
    expect(start.theme).toBe(next);
    expect(start.radius, 'Complementary old paint starts at the displayed boundary, with no jump').toBeCloseTo(previous.radius, 2);
    expect(start.duration).toBeGreaterThan(0);
    expect(start.duration).toBeLessThan(600);
    await page.evaluate(() => {
      const animation = window.heldThemeReveal;
      animation.currentTime = animation.effect.getTiming().duration * 0.35;
    });
    previous = await heldFrame(page);
    if (next === 'light') expect(previous.radius).toBeLessThan(start.radius);
    else expect(previous.radius).toBeGreaterThan(start.radius);
    sequence.push(start, previous);
  }
  await testInfo.attach('successive-theme-boundaries', { body: JSON.stringify(sequence), contentType: 'application/json' });
  await page.evaluate(() => window.heldThemeReveal.play());
  await waitForAnimations(page);
  await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
});

test('reversing after another real keyboard focus keeps the exposed palette instead of reviving an old circle', async ({ page, motionMode }, testInfo) => {
  test.skip(motionMode !== 'full', 'This regression observes dismissal of an interrupted reveal.');
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page); await waitForAnimations(page);
  const button = page.locator('[data-theme-toggle]');
  const box = await button.boundingBox();
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await holdNextReveal(page, 80); await click(); await heldFrame(page);
  await page.keyboard.press('Tab');
  // Input ends the previous decoration and releases its picture immediately.
  await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
  const clip = await quietThemeClip(page);
  await testInfo.attach('theme-pixel-clip', { body: JSON.stringify(clip), contentType: 'application/json' });
  const exposedPixels = await page.screenshot({ clip });
  await testInfo.attach('theme-initial-pixels', { body: exposedPixels, contentType: 'image/png' });
  await holdNextReveal(page, 0); await click();
  const start = await heldFrame(page);
  expect(start.theme).toBe('light');
  expect(start.duration).toBe(600);
  expect(start.radius).toBeCloseTo(Math.hypot(Math.max(box.x + box.width / 2, 400 - box.x - box.width / 2), 640 - box.y - box.height / 2), 2);
  const restartedPixels = await page.screenshot({ clip });
  await testInfo.attach('theme-forward-pixels', { body: restartedPixels, contentType: 'image/png' });
  expectOldPictureCovers(clip, start, box);
  expect(restartedPixels.equals(exposedPixels)).toBe(true);
  await page.evaluate(() => window.heldThemeReveal.play()); await waitForAnimations(page);
});

test.describe('automatic sampling across theme reversals', () => {
  test.use({ inFlightProbe: true });
  test('keeps sampling until the last retargeted circle actually finishes', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Only Automatic with real reveals collects a playback sample.');
    await loadCurrent(page); await waitForAnimations(page);
    const key = 'yunqi-motion-frame-in-flight';
    const cached = () => page.evaluate(key => sessionStorage.getItem(key), key);
    expect(await cached()).toBeNull();
    const button = page.locator('[data-theme-toggle]');
    for (const time of [80, 10, 120]) {
      await holdNextReveal(page, time);
      await button.press('Enter');
      await heldFrame(page);
      // Give the actual rAF observer enough evidence to classify, while the
      // decorative animation remains active rather than a timer guessing it.
      await page.evaluate(async () => {
        for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
      });
      expect(await cached()).toBeNull();
      await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    }
    await page.evaluate(() => window.heldThemeReveal.play());
    await waitForAnimations(page);
    await expect.poll(cached).not.toBeNull();
    await expect(page.locator('[data-motion-outgoing]')).toHaveCount(0);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', 'dark');
  });
});
