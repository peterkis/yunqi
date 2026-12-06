import { expect, loadCurrent, test, waitForAnimations } from './fixtures.mjs';

// Keep browser-generated entries intact while controlling their asynchronous delivery.
// The spec queues entries separately from disconnecting observation targets:
// https://www.w3.org/TR/intersection-observer/#notify-intersection-observers-algo
async function installDeliveryProbe(page) {
  await page.addInitScript(() => {
    const rows = [];
    const log = [];
    let sequence = 0;
    const describe = entry => ({
      time: entry.time, intersects: entry.isIntersecting,
      top: entry.boundingClientRect.top, bottom: entry.boundingClientRect.bottom,
      height: entry.boundingClientRect.height,
      rootTop: entry.rootBounds?.top, rootBottom: entry.rootBounds?.bottom,
    });
    const control = {
      hold: 'none',
      snapshot: () => rows.map(row => ({
        id: row.id, margin: row.margin, disconnected: row.disconnected,
        entries: row.entries.map(describe),
      })),
      log,
      flush(disconnectedOnly = false) {
        if (!disconnectedOnly) this.hold = 'none';
        for (const row of rows) {
          if (!row.entries.length || (disconnectedOnly && !row.disconnected)) continue;
          const entries = row.entries.splice(0);
          log.push({ kind: 'flush', id: row.id, disconnected: row.disconnected, entries: entries.map(describe) });
          row.callback(entries, row.observer);
        }
      },
    };
    window.__stageDelivery = control;
    const NativeObserver = window.IntersectionObserver;
    window.IntersectionObserver = class extends NativeObserver {
      constructor(callback, options) {
        const row = { id: ++sequence, callback, margin: options?.rootMargin ?? null, entries: [], disconnected: false };
        super((entries, observer) => {
          const isMarker = entries.some(entry =>
            entry.target.matches('.current-stage-marker') &&
            entry.target.closest('.current-chronicle')?.dataset.kind === 'qi');
          const hold = isMarker && (control.hold === (row.margin ? 'entrance' : 'bounds'));
          if (isMarker) log.push({ kind: hold ? 'queue' : 'deliver', id: row.id, margin: row.margin, entries: entries.map(describe) });
          if (hold) row.entries.push(...entries);
          else callback(entries, observer);
        }, options);
        row.observer = this;
        this.delivery = row;
        rows.push(row);
      }
      disconnect() {
        this.delivery.disconnected = true;
        super.disconnect();
      }
      takeRecords() {
        return [...this.delivery.entries.splice(0), ...super.takeRecords()];
      }
    };
  });
}

async function placeName(name, position) {
  await name.evaluate((node, ratio) => {
    const panel = node.closest('main');
    const covered = parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0;
    panel.scrollTop += node.getBoundingClientRect().top - panel.getBoundingClientRect().top
      - covered - (panel.clientHeight - covered) * ratio;
  }, position);
  await expect.poll(() => name.evaluate((node, ratio) => {
    const panel = node.closest('main');
    const covered = parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0;
    return Math.abs(node.getBoundingClientRect().top - panel.getBoundingClientRect().top
      - covered - (panel.clientHeight - covered) * ratio);
  }, position)).toBeLessThanOrEqual(1);
}

async function readyMarker(page) {
  await installDeliveryProbe(page);
  await page.setViewportSize({ width: 400, height: 640 });
  await loadCurrent(page);
  await page.locator('.current-all-stages > summary').click();
  await waitForAnimations(page);
  const name = page.locator('.current-chronicle[data-kind="qi"] h3.current-stage-marker');
  await placeName(name, 0.7);
  await expect(name).toHaveAttribute('data-marked', 'true');
  return name;
}

async function attachDelivery(page, testInfo) {
  const evidence = await page.evaluate(() => {
    const node = document.querySelector('.current-chronicle[data-kind="qi"] h3.current-stage-marker');
    const root = node?.closest('main');
    return {
      observations: window.__stageDelivery?.snapshot(),
      events: window.__stageDelivery?.log,
      final: { marked: node?.dataset.marked ?? null, name: node?.getBoundingClientRect().toJSON(),
        root: root?.getBoundingClientRect().toJSON(), scrollTop: root?.scrollTop,
        covered: root ? getComputedStyle(root).scrollPaddingTop : undefined },
    };
  });
  await testInfo.attach('stage-marker-native-delivery', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
}

test('a batch of native reading-line entries applies its final crossing', async ({ page }, testInfo) => {
  try {
    const name = await readyMarker(page);
    await page.evaluate(() => { window.__stageDelivery.hold = 'entrance'; });
    await placeName(name, 1.1);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await expect.poll(() => page.evaluate(() => window.__stageDelivery.snapshot().some(row =>
      row.margin && row.entries.some(entry => !entry.intersects && entry.height > 0)))).toBe(true);
    await placeName(name, 0.7);
    await expect.poll(() => page.evaluate(() => window.__stageDelivery.snapshot().some(row =>
      row.margin && row.entries.length >= 2 && !row.entries[0].intersects &&
      row.entries.at(-1).intersects))).toBe(true);
    await expect(name).not.toHaveAttribute('data-marked', 'true');
    await page.evaluate(() => window.__stageDelivery.flush());
    await expect(name).toHaveAttribute('data-marked', 'true');
  } finally { await attachDelivery(page, testInfo); }
});

test('queued bounds from a disconnected tab observer cannot erase a fresh crossing', async ({ page }, testInfo) => {
  try {
    const name = await readyMarker(page);
    await page.evaluate(() => { window.__stageDelivery.hold = 'bounds'; });
    await placeName(name, 1.1);
    await expect.poll(() => page.evaluate(() => window.__stageDelivery.snapshot().some(row =>
      !row.margin && row.entries.some(entry => !entry.intersects && entry.height > 0 && entry.top >= entry.rootBottom)))).toBe(true);
    await page.getByRole('link', { name: '先天对照', exact: true }).click();
    await expect(page.getByRole('form', { name: '出生运气输入' })).toBeVisible();
    await page.getByRole('link', { name: '当下运气', exact: true }).click();
    await expect(name).toBeVisible();
    await placeName(name, 0.7);
    await expect(name).toHaveAttribute('data-marked', 'true');
    await expect.poll(() => page.evaluate(() => window.__stageDelivery.snapshot().some(row =>
      row.disconnected && !row.margin && row.entries.length > 0))).toBe(true);
    await page.evaluate(() => window.__stageDelivery.flush(true));
    await expect(name).toHaveAttribute('data-marked', 'true');
  } finally { await attachDelivery(page, testInfo); }
});
