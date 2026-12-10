import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

async function hideTabsWhileReading(page) {
  const main = page.getByRole('main');
  // Match the desktop review: read just below the header while the tabs have
  // yielded their row, then activate the visible specified-time entry.
  await main.evaluate(node => { node.scrollTop = 445; });
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(445);
  await page.mouse.move(180, 260);
  await page.mouse.wheel(0, 10);
  await expect(page.locator('.panel-shell')).toHaveAttribute('data-tabs-hidden', '');
  await waitForAnimations(page);
}

test('returning to a reading passage preserves the hidden tab row and the actual visible text', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  const main = page.getByRole('main');
  const evidence = [];
  for (const traversal of ['page return', 'browser history']) {
    await hideTabsWhileReading(page);
    const before = await page.evaluate(() => {
      const main = document.querySelector('main');
      const header = document.querySelector('.panel-shell > .ds-panel-header').getBoundingClientRect();
      const x = 120, y = header.bottom + 16;
      const element = document.elementFromPoint(x, y);
      window.readingBefore = { element, x, y };
      return { top: main.scrollTop, text: element.textContent.trim(), withinMain: main.contains(element),
        inset: parseFloat(getComputedStyle(main).scrollPaddingTop), elementY: element.getBoundingClientRect().y };
    });
    expect(before.withinMain).toBe(true);
    expect(before.text).not.toBe('');
    const rect = await entry.boundingBox();
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
    await waitForAnimations(page);
    if (traversal === 'page return') await page.getByRole('button', { name: '返回', exact: true }).click();
    else await page.goBack();
    await expect(entry).toBeFocused();
    await waitForAnimations(page);
    const after = await page.evaluate(() => {
      const main = document.querySelector('main');
      const { element, x, y } = window.readingBefore;
      const hit = document.elementFromPoint(x, y);
      return { top: main.scrollTop, text: hit.textContent.trim(), sameTextAtReadingLine: hit === element,
        inset: parseFloat(getComputedStyle(main).scrollPaddingTop), elementY: element.getBoundingClientRect().y };
    });
    evidence.push({ traversal, before, after });
    await testInfo.attach(`reading-${traversal}`, { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
    expect(after.sameTextAtReadingLine).toBe(true);
    expect(after.top).toBeCloseTo(before.top, 0);
    expect(after.elementY).toBeCloseTo(before.elementY, 0);
    expect(after.inset).toBe(before.inset);
    await expect(page.locator('.panel-shell')).toHaveAttribute('data-tabs-hidden', '');
  }
  // Returning must not turn restoration into a user gesture: one pixel of
  // upward reading still reveals tabs, and keyboard focus makes them usable.
  await page.mouse.move(180, 260);
  await page.mouse.wheel(0, -1);
  await expect(page.locator('.panel-shell')).not.toHaveAttribute('data-tabs-hidden', '');
  await page.mouse.wheel(0, 10);
  await expect(page.locator('.panel-shell')).toHaveAttribute('data-tabs-hidden', '');
  await main.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('link', { name: '体质量表', exact: true })).toBeFocused();
  await expect(page.locator('.panel-shell')).not.toHaveAttribute('data-tabs-hidden', '');
});

test('a saved hidden tab row adapts to a resized reading viewport and never hides at the top', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await waitForAnimations(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await hideTabsWhileReading(page);
  await entry.click();
  await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
  await waitForAnimations(page);
  await page.setViewportSize({ width: 400, height: 1020 });
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(entry).toBeFocused();
  await waitForAnimations(page);
  await expect(page.locator('.panel-shell')).toHaveAttribute('data-tabs-hidden', '');
  const main = page.getByRole('main');
  expect(await main.evaluate(node => node.scrollTop)).toBeGreaterThan(76);
  await entry.click();
  await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
  await waitForAnimations(page);
  await page.setViewportSize({ width: 400, height: 1600 });
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(entry).toBeFocused();
  await waitForAnimations(page);
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBe(0);
  await expect(page.locator('.panel-shell')).not.toHaveAttribute('data-tabs-hidden', '');
  await expect(page.locator('.panel-shell')).not.toHaveAttribute('data-header-glass', '');
});

test('the incoming page stays within the desktop viewport throughout forward and reverse slides', async ({ page, motionMode }, testInfo) => {
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  const entry = page.getByRole('link', { name: '指定时点', exact: true });
  await entry.scrollIntoViewIfNeeded();
  await waitForAnimations(page);
  await page.evaluate(() => {
    window.slideExtents = [];
    const observed = new WeakSet();
    const sample = () => {
      // Freeze the moving pictures and inspect the live desktop scrollport.
      const frames = document.getAnimations().filter(animation =>
        animation.effect.target?.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]'));
      const slide = frames[0];
      if (slide && !observed.has(slide)) {
        observed.add(slide);
        for (const animation of frames) { animation.pause(); animation.currentTime = 0; }
        const scroller = document.scrollingElement;
        scroller.scrollLeft = 20;
        const panel = document.querySelector('.panel-shell').getBoundingClientRect();
        const clipped = frames.every(animation => {
          const host = animation.effect.target.parentElement.getBoundingClientRect();
          return host.left === panel.left && host.right === panel.right;
        });
        window.slideExtents.push({ clipped, width: scroller.clientWidth, scrollWidth: scroller.scrollWidth,
          scrollLeft: scroller.scrollLeft, footer: document.querySelector('.panel-shell__footer').getBoundingClientRect().toJSON() });
      }
      if (!window.stopViewportSampling) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const assertBounds = async count => {
    if (motionMode === 'full') {
      await expect.poll(() => page.evaluate(() => window.slideExtents.length)).toBe(count);
      const extent = await page.evaluate(() => window.slideExtents.at(-1));
      await testInfo.attach(`slide-extents-${count}`, { body: JSON.stringify(extent), contentType: 'application/json' });
      try {
        expect(extent.scrollWidth).toBe(extent.width);
        expect(extent.scrollLeft).toBe(0);
        expect(extent.clipped).toBe(true);
        expect(extent.footer.x).toBe(Math.max(0, extent.width - 400));
        expect(extent.footer.right).toBe(extent.width);
      } finally {
        await page.evaluate(() => document.getAnimations().filter(animation => animation.playState === 'paused' &&
          animation.effect.target?.matches('[data-motion-outgoing="shared-axis"] > [data-motion-picture]')).forEach(animation => animation.play()));
      }
    } else {
      expect(await page.evaluate(() => document.scrollingElement.scrollWidth)).toBe(page.viewportSize().width);
    }
    await waitForAnimations(page);
  };
  for (const [index, width] of [400, 320, 1366].entries()) {
    await page.setViewportSize({ width, height: 640 });
    await entry.click();
    await expect(page.getByRole('heading', { name: '指定时点分析', exact: true })).toBeVisible();
    await assertBounds(index * 2 + 1);
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await expect(entry).toBeFocused();
    await assertBounds(index * 2 + 2);
  }
  await page.evaluate(() => { window.stopViewportSampling = true; });
});
