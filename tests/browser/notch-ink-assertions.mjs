import { expect } from '@playwright/test';

// At the native device scale, isolate the painted glyphs in text ranges and the
// painted marks in their boxes. The centers of CSS line boxes hide font offsets.
export async function expectNotchInk(page, png, state, testInfo) {
  const evidence = await page.evaluate(async ({ encoded, state }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${encoded}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const dpr = canvas.width / innerWidth;
    const layer = document.querySelector('.yqt-notch__' + state);
    const centers = {};
    const pixelCenters = {};
    const differences = {};
    function ink(name, element, isText = false, threshold = 80) {
      let box = element.getBoundingClientRect();
      if (isText) {
        const range = document.createRange();
        range.selectNodeContents(element);
        box = range.getBoundingClientRect();
      }
      let first = Infinity;
      let last = -Infinity;
      for (let y = Math.floor(box.top * dpr); y < Math.ceil(box.bottom * dpr); y++) {
        for (let x = Math.floor(box.left * dpr); x < Math.ceil(box.right * dpr); x++) {
          const i = (y * canvas.width + x) * 4;
          // Luminous text/markers stand above the black shell and dark pill;
          // use a separate threshold for the neutral 14% progress track.
          if (pixels[i + 3] === 255 && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > threshold) {
            first = Math.min(first, y);
            last = Math.max(last, y);
          }
        }
      }
      if (!Number.isFinite(first)) throw new Error('No painted pixels for ' + name);
      pixelCenters[name] = (first + last + 1) / 2;
      centers[name] = pixelCenters[name] / dpr;
    }
    function compare(mark, text) {
      // Subtract the exact half-pixel centers before converting to logical units.
      differences[mark + ' vs ' + text] = Math.abs(pixelCenters[mark] - pixelCenters[text]) / dpr;
    }
    const find = selector => layer.querySelector(selector);
    const current = state === 'compact';
    const title = find(current ? '.yqt-notch__compact-title' : '.yqt-notch__year');
    ink('ganzhi', title.querySelector('.yqt-notch__ganzhi'), true);
    ink('period', title.querySelector('.yqt-notch__separator').nextElementSibling, true);
    ink('title separator', title.querySelector('.yqt-notch__separator'));
    ink('progress ring', find('.yqt-notch__progress-ring'), false, 18);
    compare('progress ring', 'ganzhi');
    compare('title separator', 'ganzhi');
    compare('title separator', 'period');
    if (current) {
      ink('guest dot', find('.yqt-notch__dot'));
      compare('guest dot', 'period');
    } else {
      const hint = find('.yqt-notch__hint');
      ink('expand', hint.querySelector('span'), true);
      ink('arrow', hint.querySelector('svg'));
      compare('arrow', 'expand');
      for (const [index, group] of layer.querySelectorAll('.yqt-notch__qi').entries()) {
        const dot = 'annual dot ' + index;
        const label = 'annual qi ' + index;
        ink(dot, group.querySelector('.yqt-notch__dot'));
        ink(label, group.lastElementChild, true);
        compare(dot, label);
      }
      const stage = find('.yqt-notch__stage');
      ink('stage', stage.firstElementChild, true);
      ink('footer separator', stage.querySelector('.yqt-notch__separator'));
      ink('guest dot', stage.querySelector('.yqt-notch__dot'));
      ink('guest qi', stage.lastElementChild, true);
      compare('footer separator', 'stage');
      compare('guest dot', 'guest qi');
    }
    const badge = find('.yqt-notch__badge');
    ink('relation', badge.firstElementChild, true);
    compare('relation', current ? 'period' : 'stage');
    if (badge.querySelector('.yqt-notch__separator')) {
      ink('relation separator', badge.querySelector('.yqt-notch__separator'));
      ink('second relation', badge.lastElementChild, true);
      compare('relation separator', 'relation');
      compare('relation separator', 'second relation');
    }
    return { state, dpr, centers, differences };
  }, { encoded: png.toString('base64'), state });
  await testInfo.attach(`${state}-ink-dpr-${evidence.dpr}`, {
    body: JSON.stringify(evidence, null, 2), contentType: 'application/json',
  });
  // Up to one logical pixel for mixed CJK sizes, plus half a physical pixel
  // for the two independently rasterized edges at fractional display scales.
  for (const [pair, delta] of Object.entries(evidence.differences)) {
    expect(delta, `${state} ${pair} at DPR ${evidence.dpr}`).toBeLessThanOrEqual(1 + 0.5 / evidence.dpr);
  }
}
