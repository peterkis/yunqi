import { test, expect, loadCurrent, waitForAnimations } from './fixtures.mjs';
import { expectMotionCopy } from './motion-helpers.mjs';

// Only the browser owns these timestamps. The application's own probe decides
// whether to downgrade. Record trusted input separately from driver overhead.
function collectMotion() {
  const sample = { intervals: [], loaf: [], clicks: [] };
  let previous;
  let frame;
  let observer;
  const tick = timestamp => {
    if (previous !== undefined && timestamp > previous) sample.intervals.push(timestamp - previous);
    previous = timestamp;
    frame = requestAnimationFrame(tick);
  };
  const onClick = event => {
    const link = event.target.closest('.ds-segmented-nav__link');
    if (event.isTrusted && link) sample.clicks.push({ path: link.pathname, time: event.timeStamp });
  };
  const record = entries => {
    for (const { startTime, duration } of entries) sample.loaf.push({ startTime, duration });
  };
  if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    observer = new PerformanceObserver(list => record(list.getEntries()));
    observer.observe({ type: 'long-animation-frame', buffered: false });
  }
  window.addEventListener('click', onClick, true);
  frame = requestAnimationFrame(tick);
  return {
    stop() {
      cancelAnimationFrame(frame);
      window.removeEventListener('click', onClick, true);
      if (observer) {
        record(observer.takeRecords());
        observer.disconnect();
      }
      return sample;
    },
  };
}

test('CPU load preserves usable tabs, focus and an accurate automatic motion decision', async ({
  page, context, browser,
}, testInfo) => {
  test.setTimeout(90_000);
  const { cpuRate: rate, motionTier: tier } = testInfo.project.metadata;
  expect([1, 2, 4, 6, 10, 20]).toContain(rate);
  const cdp = await context.newCDPSession(page);
  const tabs = [];
  const report = {
    rate, tier, browser: browser.version(), viewport: page.viewportSize(),
    observations: [], sample: null, phase: 'initialization',
  };
  testInfo.annotations.push({ type: 'motion-cpu', description: `${rate}x ${tier}` });
  let collector;
  try {
    // Avoid throttling the initial API load or the accessibility-tree lookup.
    // No focus or hover is applied here. Both genuine clicks run at the test rate.
    await loadCurrent(page);
    await expect(page.locator('.theme-root')).toHaveAttribute('data-motion', 'full');
    expect(await page.evaluate(() => sessionStorage.getItem('yunqi-motion-frame-in-flight'))).toBeNull();
    for (const label of ['先天对照', '当下运气']) {
      const tab = page.getByRole('link', { name: label, exact: true });
      await expect(tab).toHaveCount(1);
      tabs.push({ label, target: await tab.elementHandle() });
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    collector = await page.evaluateHandle(collectMotion);
    for (const { label, target } of tabs) {
      report.phase = label;
      await target.click({ noWaitAfter: true });
      await expect(page).toHaveURL(label === '先天对照' ? /\/yunqi\/birth$/ : /\/yunqi\/current$/);
      if (label === '先天对照') {
        const age = page.getByRole('textbox', { name: '年龄', exact: true });
        await expect(age).toBeFocused();
        await expect(age).toBeEditable();
      } else await expect(page.getByRole('main')).toBeFocused();
      await waitForAnimations(page);
      report.observations.push(await page.evaluate(label => ({
        label, level: document.querySelector('.theme-root').dataset.motion,
        stored: sessionStorage.getItem('yunqi-motion-frame-in-flight'),
      }), label));
    }
    report.phase = 'decision';
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('yunqi-motion-frame-in-flight')))
      .toMatch(/^(full|frame-in-flight)$/);
    report.sample = await collector.evaluate(handle => handle.stop());
    await collector.dispose();
    collector = undefined;
    expect(report.sample.clicks.map(click => click.path)).toEqual(['/yunqi/birth', '/yunqi/current']);
    expect(report.sample.intervals.length).toBeGreaterThan(0);
    const actual = await page.evaluate(() => ({
      level: document.querySelector('.theme-root').dataset.motion,
      stored: sessionStorage.getItem('yunqi-motion-frame-in-flight'),
    }));
    const downgraded = actual.stored === 'frame-in-flight';
    const reason = downgraded ? 'frame-in-flight' : 'default';
    Object.assign(report, actual, { reason, downgraded });
    expect(actual.level).toBe(downgraded ? 'reduced' : 'full');
    await expectMotionCopy(page, { level: actual.level, reason, engine: `Chromium ${browser.version().split('.')[0]}` });
    report.phase = 'complete';
    if (rate === 20) {
      // Preserve the original stress expectation only in the isolated diagnostic job.
      expect.soft(actual.level, '20x stress did not trigger the expected downgrade on this host').toBe('reduced');
      expect.soft(actual.stored).toBe('frame-in-flight');
    }
  } finally {
    try {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      if (collector) report.sample = await collector.evaluate(handle => handle.stop());
    } finally {
      await testInfo.attach(`${rate}x-cpu-motion-observation`, {
        body: JSON.stringify(report), contentType: 'application/json',
      });
      await Promise.all([...tabs.map(({ target }) => target.dispose()), collector?.dispose(), cdp.detach()]);
    }
  }
});
