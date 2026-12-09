import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';

// The scrollbar tests need the native thumb even in headless Chromium.
test.use({ launchOptions: { executablePath: process.env.YUNQI_BROWSER_EXECUTABLE, ignoreDefaultArgs: ['--hide-scrollbars'] } });

function sampleFooterTransition(main, scrollTop, times, { finish = true } = {}) {
  return main.evaluate((element, { scrollTop, times, finish }) => {
    const shell = element.parentElement;
    const footer = shell.querySelector(':scope > footer');
    const overview = element.querySelector('.current-overview');
    const actions = shell.querySelector(':scope > .panel-shell__actions');
    const primary = actions?.querySelector('button');
    function measure() {
      const bounds = footer.getBoundingClientRect();
      const style = getComputedStyle(footer);
      const clipTopPercent = Number(/^inset\(([\d.]+)%/.exec(style.clipPath)?.[1] ?? 0);
      const action = primary?.getBoundingClientRect();
      return {
        bottom: element.getBoundingClientRect().bottom,
        width: element.clientWidth,
        scrollRange: element.scrollHeight - element.clientHeight,
        scrollReserve: getComputedStyle(element, '::after').blockSize,
        readingTop: overview ? overview.getBoundingClientRect().top + element.scrollTop : null,
        footerTop: bounds.top + bounds.height * clipTopPercent / 100,
        footerTextTop: bounds.top,
        opacity: Number(style.opacity),
        actionsBottom: actions?.getBoundingClientRect().bottom ?? null,
        actionReceivesPointer: action ? primary.contains(document.elementFromPoint(action.x + action.width / 2, action.y + action.height / 2)) : null,
      };
    }

    const before = measure();
    return new Promise(resolve => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        // Flush the new style before sampling the actual CSS transitions.
        footer.getBoundingClientRect();
        const transitions = [
          ...footer.getAnimations(),
          ...element.getAnimations({ subtree: true }).filter(({ effect }) =>
            effect?.target === element && effect.pseudoElement === '::after'),
        ];
        for (const animation of transitions) animation.pause();
        const frames = times.map(time => {
          for (const animation of transitions) animation.currentTime = time;
          return measure();
        });
        if (finish) {
          for (const animation of transitions) animation.finish();
        }
        resolve({ before, frames });
      });
      observer.observe(shell, { attributes: true, attributeFilter: ['data-footer-hidden'] });
      element.scrollTop = scrollTop;
    });
  }, { scrollTop, times, finish });
}

function spaceBelowMain(main) {
  return main.evaluate(element =>
    element.parentElement.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom);
}

test('the footer meets the reading edge throughout return and reversal', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.evaluate(() => document.fonts.ready);
  const main = page.getByRole('main');
  const exit = await sampleFooterTransition(main, 4, [0, 80, 300]);
  const entry = await sampleFooterTransition(main, 0, [0, 80, 300]);
  const [start, middle, end] = entry.frames;
  await testInfo.attach('footer-transition-geometry', { body: JSON.stringify({ exit, entry }), contentType: 'application/json' });

  if (motionMode === 'off') {
    expect(entry.frames).toEqual([end, end, end]);
  } else {
    expect(Math.abs(start.bottom - entry.before.bottom), 'The reading edge holds its position at the start of entry').toBeLessThanOrEqual(1);
    expect(middle.bottom).toBeLessThan(start.bottom);
    expect(middle.bottom).toBeGreaterThan(end.bottom);
    expect(exit.frames[1].bottom).toBeGreaterThan(exit.frames[0].bottom);
    expect(exit.frames[1].bottom).toBeLessThan(exit.frames[2].bottom);
  }

  const interrupted = await sampleFooterTransition(main, 4, [0, 80], { finish: false });
  const reversed = await sampleFooterTransition(main, 0, [0, 40, 300]);
  if (motionMode !== 'off') {
    expect(Math.abs(interrupted.frames.at(-1).bottom - reversed.frames[0].bottom)).toBeLessThanOrEqual(1);
  }
  for (const frame of [...exit.frames, ...entry.frames, ...interrupted.frames, ...reversed.frames]) {
    expect(Math.abs(frame.bottom - frame.footerTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(frame.readingTop - exit.before.readingTop)).toBeLessThanOrEqual(1);
    expect(frame.width).toBe(exit.before.width);
  }
  expect(end.bottom).toBe(exit.before.bottom);
  if (motionMode === 'reduced') {
    expect(start.footerTextTop).toBe(end.footerTextTop);
    expect(start.opacity).toBe(0);
    expect(middle.opacity).toBeGreaterThan(0);
    expect(middle.opacity).toBeLessThan(1);
  }
  expect(end.opacity).toBe(1);
});

test('the pinned assessment action stays above the returning footer and receives pointer input', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  const action = page.locator('.panel-shell__actions').getByRole('button', { name: '开始体质测评', exact: true });
  await expect(action).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await waitForAnimations(page);

  const main = page.getByRole('main');
  const footer = page.locator('#yunqi-panel > footer');
  await main.press('Control+Home');
  await expect(footer).not.toHaveAttribute('inert');
  await waitForAnimations(page);
  await action.evaluate(element => element.focus({ preventScroll: true }));
  const exit = await sampleFooterTransition(main, 4, [0, 80, 300]);
  const entry = await sampleFooterTransition(main, 0, [0, 80, 300]);
  for (const frame of [...exit.frames, ...entry.frames]) {
    expect(Math.abs(frame.actionsBottom - frame.footerTop)).toBeLessThanOrEqual(1);
    expect(frame.actionReceivesPointer).toBe(true);
  }
  await expect(action).toBeFocused();
});

test('scroll chrome has no hairline and the footer hides at four pixels until reaching the top', async ({ page, motionMode }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const shell = page.locator('#yunqi-panel');
  const main = page.getByRole('main');
  const footer = shell.locator(':scope > footer');
  const header = shell.locator(':scope > header');
  const scrollTo = async top => {
    await main.evaluate((element, scrollTop) => { element.scrollTop = scrollTop; }, top);
    await expect.poll(() => main.evaluate(element => element.scrollTop)).toBe(top);
  };
  const footerPosition = await footer.boundingBox();
  const bottomSpace = () => spaceBelowMain(main);
  expect(await bottomSpace()).toBeCloseTo(footerPosition.height, 0);
  await expect(footer).toHaveCSS('border-top-width', '0px');
  await scrollTo(3);
  await expect(shell).toHaveAttribute('data-header-glass', '');
  expect(await header.evaluate(element => getComputedStyle(element, '::before').boxShadow)).toBe('none');
  await expect(footer).not.toHaveAttribute('inert');
  await scrollTo(4);
  await expect(footer).toHaveAttribute('inert', '');
  if (motionMode !== 'off') {
    const timing = 'cubic-bezier(0.2, 0.7, 0.3, 1)';
    const properties = motionMode === 'full' ? ['margin-block-start', 'transform'] : ['margin-block-start', 'opacity', 'clip-path'];
    await expect(footer).toHaveCSS('transition-property', properties.join(', '));
    await expect(footer).toHaveCSS('transition-duration', properties.map(() => '0.3s').join(', '));
    await expect(footer).toHaveCSS('transition-timing-function', properties.map(() => timing).join(', '));
  }
  await expect.poll(bottomSpace).toBeCloseTo(0, 0);
  if (motionMode === 'reduced') {
    await expect(footer).toHaveCSS('transform', 'none');
    await expect(footer).toHaveCSS('opacity', '0');
    expect(await footer.boundingBox()).toEqual(footerPosition);
  } else {
    await expect(footer).not.toBeInViewport();
    await expect(footer).toHaveCSS('opacity', '1');
  }
  await scrollTo(2);
  await expect(footer).toHaveAttribute('inert', '');
  await expect.poll(bottomSpace).toBeCloseTo(0, 0);
  await scrollTo(0);
  await expect(footer).not.toHaveAttribute('inert');
  await expect(footer).toHaveCSS('opacity', '1');
  await expect(footer).toBeInViewport({ ratio: 1 });
  expect(await bottomSpace()).toBeCloseTo(footerPosition.height, 0);

  if (motionMode === 'full') {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await scrollTo(4);
    await expect(footer).toHaveCSS('transition-property', 'margin-block-start, opacity, clip-path');
    await expect(footer).toHaveCSS('transform', 'none');
    await expect(footer).toHaveCSS('opacity', '0');
    await expect.poll(bottomSpace).toBeCloseTo(0, 0);
    await scrollTo(0);
    await expect(footer).toHaveCSS('opacity', '1');
  }
});

async function loadNearFitCurrent(page, nearFit = 18) {
  await page.setViewportSize({ width: 400, height: 1000 });
  await loadCurrent(page);
  await page.evaluate(() => document.fonts.ready);
  const main = page.getByRole('main');
  const footer = page.locator('#yunqi-panel > footer');
  const range = () => main.evaluate(element => element.scrollHeight - element.clientHeight);
  await page.setViewportSize({ width: 400, height: 1000 + await range() - nearFit });
  await expect.poll(range).toBe(nearFit);
  return { main, footer, range, nearFit };
}

test('a nearly fitting page keeps the footer hidden until the reader returns to the top', async ({ page, motionMode }) => {
  for (const overflow of [4, 18]) {
    await test.step(`${overflow}px initial overflow`, async () => {
      const { main, footer, range, nearFit } = await loadNearFitCurrent(page, overflow);
      await main.evaluate(element => { element.scrollTop = 4; });
      await expect(footer).toHaveAttribute('inert', '');
      await expect.poll(() => main.evaluate(element => element.scrollTop)).toBe(1);
      await expect.poll(range).toBe(1);
      await expect.poll(() => spaceBelowMain(main)).toBe(0);

      const times = [0, 16, 40, 130, 150, 299, 300];
      const { before, frames } = await sampleFooterTransition(main, 0, times);
      for (const [index, frame] of frames.entries()) {
        const time = times[index];
        const held = motionMode !== 'off' && time < 300;
        expect(frame.width, `Reading width at ${time}ms`).toBe(before.width);
        expect(frame.scrollRange, `Scroll range at ${time}ms`).toBeGreaterThan(0);
        expect(frame.scrollReserve, `Scrollbar reserve at ${time}ms`).toBe(held ? '1px' : '0px');
      }
      await expect(footer).not.toHaveAttribute('inert');
      await expect(footer).toBeInViewport({ ratio: 1 });
      await expect.poll(range).toBe(nearFit);
    });
  }
});

test('a nearly fitting page retains scroll travel when :has() is unavailable', async ({ page, baseURL, motionMode }) => {
  test.skip(motionMode !== 'full', 'Exercise the missing-selector fallback once from Automatic mode.');
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => args[0] !== 'selector(:has(*))' && supports(...args);
  });
  // An unknown pseudo-class lets Chromium apply its own invalid-selector parsing.
  let simulatedLegacyStylesheet = false;
  await page.route(`${baseURL}/src/styles/panel-shell.css`, async route => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replaceAll(':has(', ':unsupported-has(');
    simulatedLegacyStylesheet = source !== body;
    await route.fulfill({ response, body });
  });

  const { main, footer, range, nearFit } = await loadNearFitCurrent(page);
  expect(simulatedLegacyStylesheet).toBe(true);
  await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'off');
  const scrollTop = () => main.evaluate(element => element.scrollTop);

  await main.hover();
  await page.mouse.wheel(0, 4);
  await expect.poll(range).toBe(1);
  await expect.poll(scrollTop).toBe(1);
  await expect(footer).toHaveAttribute('inert', '');

  await page.mouse.wheel(0, -4);
  await expect.poll(scrollTop).toBe(0);
  await expect(footer).not.toHaveAttribute('inert');
  await expect.poll(range).toBe(nearFit);
});

test('browser history restores the footer state of each visit at the same shallow offset', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const footer = page.locator('#yunqi-panel > footer');
  const constitution = page.getByRole('link', { name: '体质量表', exact: true });
  const current = page.getByRole('link', { name: '当下运气', exact: true });
  await main.evaluate(element => {
    const panel = element.parentElement;
    const footer = panel.querySelector(':scope > footer');
    const grip = panel.querySelector(':scope > .panel-height-grip');
    function measure() {
      return {
        key: history.state?.key,
        scrollTop: element.scrollTop,
        footerHidden: footer.hasAttribute('inert'),
        footerSpace: panel.clientHeight - element.offsetTop - element.offsetHeight - (grip?.offsetHeight ?? 0),
      };
    }
    function watch(targetKey) {
      window.currentFooterArrival = new Promise(resolve => {
        function sample() {
          if (history.state?.key === targetKey && panel.dataset.route === '/yunqi/current' &&
              element.querySelector('.current-yunqi-page')?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
            resolve(measure());
          } else requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
    }
    window.currentFooterHistory = { measure, watch };
  });
  async function setTop(top) {
    await main.evaluate((element, value) => { element.scrollTop = value; }, top);
    await expect.poll(() => main.evaluate(element => element.scrollTop)).toBe(top);
  }
  async function expectReading(hidden) {
    await expect.poll(() => main.evaluate(element => element.scrollTop)).toBe(2);
    if (hidden) await expect(footer).toHaveAttribute('inert', '');
    else await expect(footer).not.toHaveAttribute('inert');
    await expect.poll(() => spaceBelowMain(main)).toBe(hidden ? 0 : 36);
  }
  async function expectArrival(navigate, departure) {
    await page.evaluate(key => window.currentFooterHistory.watch(key), departure.key);
    await navigate();
    const first = await page.evaluate(() => window.currentFooterArrival);
    await testInfo.attach('shallow-history-first-frame', {
      body: JSON.stringify({ departure, first }), contentType: 'application/json',
    });
    expect(first, 'The first visible frame matches the footer geometry saved for this visit').toEqual(departure);
    await expectReading(departure.footerHidden);
  }
  await setTop(4);
  await expect(footer).toHaveAttribute('inert', '');
  await setTop(2);
  await expectReading(true);
  const hiddenVisit = await page.evaluate(() => window.currentFooterHistory.measure());
  await constitution.click();
  await expect(page).toHaveURL(/\/yunqi\/constitution/);
  await expect(footer).not.toHaveAttribute('inert');
  await expectArrival(() => page.goBack(), hiddenVisit);

  // A second visit reaches the same offset while its footer is visible.
  await page.goForward();
  await expect(footer).not.toHaveAttribute('inert');
  await current.click();
  await expect(page).toHaveURL(/\/yunqi\/current/);
  await setTop(0);
  await expect(footer).not.toHaveAttribute('inert');
  await setTop(2);
  await expectReading(false);
  const visibleVisit = await page.evaluate(() => window.currentFooterHistory.measure());
  expect(visibleVisit.key).not.toBe(hiddenVisit.key);
  await page.goBack();
  await expect(page).toHaveURL(/\/yunqi\/constitution/);
  await expectArrival(() => page.goBack(), hiddenVisit);
  await page.goForward();
  await expect(page).toHaveURL(/\/yunqi\/constitution/);
  await expectArrival(() => page.goForward(), visibleVisit);
});

test('idle scrollbars lighten in both themes and defer to high contrast', async ({ page }) => {
  await loadCurrent(page);
  const main = page.getByRole('main');
  const readThumb = () => main.evaluate(element => {
    const computed = getComputedStyle(element);
    const ctx = new OffscreenCanvas(1, 1).getContext('2d');
    function channels(color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
    }
    return {
      color: channels(computed.scrollbarColor.slice(0, computed.scrollbarColor.indexOf(')') + 1)),
      active: channels(computed.getPropertyValue('--scrollbar-thumb-active')),
      lightSurface: channels(getComputedStyle(document.documentElement).getPropertyValue('--surface-page')),
    };
  });

  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await expect(main).toHaveCSS('--scrollbar-accent-weight', theme === 'light' ? '64%' : '70%');
    await expect(main).not.toHaveCSS('scrollbar-color', 'auto');
    await waitForAnimations(page);
    const idle = await readThumb();
    for (const [index, channel] of idle.color.entries()) {
      expect(channel).toBeGreaterThan(idle.active[index]);
      expect(Math.abs(channel - Math.round(idle.active[index] * 0.9 + idle.lightSurface[index] * 0.1))).toBeLessThanOrEqual(1);
    }
    const thumb = await main.evaluate(element => {
      const gutter = element.offsetWidth - element.clientWidth;
      const bounds = element.getBoundingClientRect();
      return gutter > 0 ? { x: bounds.right - gutter / 2, y: bounds.top + 18 } : null;
    });
    // An overlay scrollbar has no fixed gutter to target.
    if (thumb) {
      await page.mouse.move(thumb.x, thumb.y);
      await page.mouse.down();
      await expect(main).toHaveAttribute('data-scrollbar-dragging', '');
      expect((await readThumb()).color).toEqual(idle.active);
      await page.mouse.move(thumb.x, thumb.y + 24, { steps: 3 });
      await expect.poll(() => main.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      await page.mouse.up();
      await expect(main).not.toHaveAttribute('data-scrollbar-dragging');
      expect((await readThumb()).color).toEqual(idle.color);
      await main.evaluate(element => { element.scrollTop = 0; });
      await expect(page.locator('#yunqi-panel > footer')).toBeInViewport({ ratio: 1 });
    }
  }
  await page.emulateMedia({ contrast: 'more' });
  await expect(main).toHaveCSS('scrollbar-color', 'auto');
});

test('top tabs keep a two-height reading zone, retain glass on exit and reveal on reversal or keyboard focus', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const tabs = page.getByRole('navigation', { name: '工作台导航' });
  const shell = page.locator('.panel-shell');
  const bar = page.locator('.panel-shell__tabs');
  const layer = page.locator('.panel-shell__nav-surface');
  const glassFilter = /blur\(8px\) saturate\((1\.5|150%)\)/;
  await expect(tabs).toBeVisible();
  await expect(tabs).toHaveCSS('backdrop-filter', glassFilter);
  const restingFill = await tabs.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.evaluate(() => document.fonts.ready);
  const track = await tabs.boundingBox();
  const y = () => main.evaluate(n => n.scrollTop);
  const wheel = async amount => {
    const before = await y();
    await page.mouse.wheel(0, amount);
    await expect.poll(y).toBe(before + amount);
  };
  await main.hover();
  const protectedTop = track.height * 2;
  await main.evaluate((n, pos) => { n.scrollTop = pos; }, protectedTop - 6);
  await expect.poll(y).toBe(protectedTop - 6);
  await wheel(6);
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  // Move deeper using restoration-style scrolling. The tabs stay available.
  const start = protectedTop + 20;
  await main.evaluate((n, pos) => { n.scrollTop = pos; }, start);
  await expect.poll(y).toBe(start);
  await expect(shell).toHaveAttribute('data-footer-hidden', '');
  await expect.poll(() => spaceBelowMain(main), { message: 'The footer has released all of its reading space' }).toBe(0);
  const anchor = main.locator('.current-overview').first();
  const anchorY = (await anchor.boundingBox()).y;
  const readingHeight = () => main.evaluate(n => n.clientHeight - (parseFloat(getComputedStyle(n).scrollPaddingTop) || 0));
  const viewport = await readingHeight();
  const rowHeight = (await bar.boundingBox()).height;
  for (const distance of [2, 3, 1]) await wheel(distance);
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  const before = await bar.evaluate(node => {
    const track = node.querySelector('nav');
    const paint = getComputedStyle(track);
    return {
      fill: paint.backgroundColor, blur: paint.backdropFilter, shadow: paint.boxShadow,
      wrapperFill: getComputedStyle(node).backgroundColor,
      wrapperImage: getComputedStyle(node).backgroundImage,
    };
  });
  await bar.evaluate((node, mode) => {
    const shell = node.closest('.panel-shell');
    const clip = node.closest('.panel-shell__navigation');
    const track = node.querySelector('nav');
    const moving = mode === 'reduced' ? node : node.parentElement;
    window.tabsExitSample = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (!shell.hasAttribute('data-tabs-hidden')) return;
        observer.disconnect();
        const property = mode === 'reduced' ? 'opacity' : 'transform';
        const animation = moving.getAnimations().find(item => item.transitionProperty === property);
        if (animation) {
          animation.pause();
          animation.currentTime = 75;
        }
        const bounds = track.getBoundingClientRect();
        const viewport = clip.getBoundingClientRect();
        const paint = getComputedStyle(track);
        const sample = {
          fill: paint.backgroundColor, blur: paint.backdropFilter, shadow: paint.boxShadow,
          wrapperFill: getComputedStyle(node).backgroundColor,
          wrapperImage: getComputedStyle(node).backgroundImage,
          visibleHeight: Math.max(0, Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top)),
          opacity: Number(getComputedStyle(node).opacity),
        };
        animation?.finish();
        resolve(sample);
      });
      observer.observe(shell, { attributes: true, attributeFilter: ['data-tabs-hidden'] });
    });
  }, motionMode);
  await wheel(1);
  await expect(shell).toHaveAttribute('data-tabs-hidden', '');
  const exit = await page.evaluate(() => window.tabsExitSample);
  await testInfo.attach('tabs-exit-paint', { body: JSON.stringify({ before, exit }, null, 2), contentType: 'application/json' });
  expect(before.wrapperFill).toBe('rgba(0, 0, 0, 0)');
  expect(before.wrapperImage).toBe('none');
  if (motionMode !== 'off') {
    expect(exit.visibleHeight).toBeGreaterThan(0);
    expect(exit.opacity).toBeGreaterThan(0);
  }
  expect(exit).toMatchObject(before);
  const moving = motionMode === 'reduced' ? bar : layer;
  await expect(moving).toHaveCSS('transition-duration', motionMode === 'off' ? '0s' : '0.3s');
  if (motionMode !== 'off') {
    await expect(moving).toHaveCSS('transition-property', motionMode === 'full' ? 'transform' : 'opacity');
    await expect(moving).toHaveCSS('transition-timing-function', 'cubic-bezier(0.2, 0.7, 0.3, 1)');
  }
  if (motionMode === 'reduced') {
    await expect(bar).toHaveCSS('opacity', '0');
    await expect(layer).toHaveCSS('transform', 'none');
  } else {
    await expect.poll(async () => (await layer.boundingBox()).y).toBeLessThanOrEqual(track.y - rowHeight);
    await expect(bar).toHaveCSS('opacity', '1');
  }
  expect(await readingHeight()).toBe(viewport + rowHeight);
  expect((await anchor.boundingBox()).y).toBeCloseTo(anchorY - 7, 0);
  const underneath = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('main') != null,
    { x: track.x + 10, y: track.y + track.height / 2 });
  expect(underneath).toBe(true);
  await wheel(-1);
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  await expect(shell).toHaveAttribute('data-header-glass', '');
  expect(await y()).toBeGreaterThan(0);
  await expect(tabs).toHaveCSS('backdrop-filter', glassFilter);
  await expect(tabs).toHaveCSS('background-color', restingFill);
  await expect(bar).toHaveCSS('background-image', 'none');
  await expect(bar).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(bar).toHaveCSS('opacity', '1');
  await wheel(7);
  await expect(shell).toHaveAttribute('data-tabs-hidden', '');
  await main.focus();
  await page.keyboard.press('Shift+Tab');
  const last = tabs.getByRole('link', { name: '体质量表' });
  await expect(last).toBeFocused();
  await expect(shell).not.toHaveAttribute('data-tabs-hidden', '');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/constitution/);
  await expect(shell).not.toHaveAttribute('data-header-glass', '');
  await expect.poll(y).toBe(0);
  await expect(tabs).toHaveCSS('backdrop-filter', glassFilter);
});

test('visible tabs use translucent glass at the top and over the scroller, with contrast fallbacks', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const main = page.getByRole('main');
  const tabs = page.getByRole('navigation', { name: '工作台导航' });
  const bar = page.locator('.panel-shell__tabs');
  const shell = page.locator('.panel-shell');
  const active = tabs.getByRole('link', { name: '当下运气' });
  const { navigationBottom, shadowRoom } = await tabs.evaluate(node => ({
    navigationBottom: node.closest('.panel-shell__navigation').getBoundingClientRect().bottom,
    shadowRoom: node.closest('.panel-shell__nav-clip').getBoundingClientRect().bottom - node.getBoundingClientRect().bottom,
  }));
  expect((await main.boundingBox()).y).toBe(navigationBottom);
  expect(shadowRoom).toBeGreaterThanOrEqual(8);
  await main.evaluate(node => { node.scrollTop = 188; });
  await expect(shell).toHaveAttribute('data-header-glass', '');
  await expect(tabs).toHaveCSS('backdrop-filter', /^blur\(8px\)/);
  const scroller = await main.boundingBox();
  const track = await tabs.boundingBox();
  expect(track.y).toBeGreaterThanOrEqual(scroller.y);
  expect(track.y + track.height).toBeLessThanOrEqual(scroller.y + scroller.height);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题', exact: true }).click();
    await expect(page.locator('.theme-root')).toHaveAttribute('data-theme', theme);
    const fill = await tabs.evaluate(node => {
      const canvas = document.createElement('canvas');
      const paint = canvas.getContext('2d');
      paint.fillStyle = getComputedStyle(node).backgroundColor;
      paint.fillRect(0, 0, 1, 1);
      return paint.getImageData(0, 0, 1, 1).data[3];
    });
    expect(fill).toBeGreaterThan(100);
    expect(fill).toBeLessThan(130);
    await expect(active).toHaveAttribute('aria-current', 'page');
    if (motionMode === 'off') await page.screenshot({ path: testInfo.outputPath('floating-tabs-' + theme + '.png') });
  }
  await page.emulateMedia({ contrast: 'more' });
  await expect(tabs).toHaveCSS('backdrop-filter', 'none');
  await expect(bar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.emulateMedia({ contrast: 'no-preference' });
  await expect(tabs).toHaveCSS('backdrop-filter', /^blur\(8px\)/);
  await main.evaluate(node => { node.scrollTop = 0; });
  await expect(shell).not.toHaveAttribute('data-header-glass', '');
  await expect(tabs).toHaveCSS('backdrop-filter', /^blur\(8px\)/);
});

test.describe('scroll tabs with an explicit standard preset', () => {
  test.use({ motionPreference: 'full' });
  test('honours the OS reduce-motion setting while preserving the keyboard path', async ({ page, motionMode }) => {
    test.skip(motionMode !== 'full', 'Exercises the standard preset with an independent OS setting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 400, height: 640 });
    await loadCurrent(page);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    const main = page.getByRole('main');
    await main.focus();
    await page.keyboard.press('PageDown');
    await expect(page.locator('.panel-shell__tabs')).toHaveCSS('opacity', '0');
    await expect(page.locator('.panel-shell__nav-surface')).toHaveCSS('transform', 'none');
    await page.keyboard.press('Home');
    await expect(page.locator('.panel-shell__tabs')).toHaveCSS('opacity', '1');
  });
});
