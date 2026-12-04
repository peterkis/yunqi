const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { readSettledCare, confirmSettledCare } = require('./verify-window-geometry.cjs');
const globals = ['window', 'document', 'getComputedStyle', 'innerWidth', 'innerHeight'];
const original = new Map(globals.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
afterEach(() => {
  for (const [name, descriptor] of original) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});
function fixture() {
  const care = { getAttribute: () => 'false', opacity: '1' };
  const notch = {
    isConnected: true, dataset: { state: 'care', motionPhase: 'settled' }, error: false,
    querySelector: () => care, hasAttribute: () => notch.error,
    getBoundingClientRect: () => ({ width: 372, height: 36, left: 22, right: 394, top: 0 }),
  };
  const snapshot = { processId: 42, enabledHour: '2026-12-04T12', claimed: true,
    frame: { epoch: 8, sequence: 3, commit: true, settledCompact: false,
      shape: { width: 372, height: 36, radius: 18, points: [] } } };
  globalThis.document = { querySelector: () => notch };
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async command => {
    assert.equal(command, 'notch_care_snapshot');
    return snapshot;
  } } };
  globalThis.getComputedStyle = () => ({ opacity: care.opacity });
  globalThis.innerWidth = 416;
  globalThis.innerHeight = 184;
  return { care, notch, snapshot };
}
const request = { baselineEpoch: 7, processId: 42 };
test('a fresh owner-accepted commit and visible care return the exact native evidence', async () => {
  const { snapshot } = fixture();
  assert.equal(await readSettledCare(request), snapshot);
});
for (const [name, change] of [
  ['same epoch from a previous commit', value => { value.frame.epoch = 7; }],
  ['older rejected frame', value => { value.frame.epoch = 6; }],
  ['prepare frame before native commit', value => { value.frame.commit = false; }],
  ['initial frame without an acknowledged sequence', value => { value.frame.sequence = 0; }],
  ['compact terminal frame', value => { value.frame.settledCompact = true; }],
  ['preview rather than care geometry', value => { value.frame.shape.height = 168; }],
  ['wrong care width', value => { value.frame.shape.width = 370; }],
  ['different process at the debug endpoint', value => { value.processId = 99; }],
  ['missing scheduler readiness', value => { value.enabledHour = null; }],
  ['native claim already dismissed', value => { value.claimed = false; }],
  ['no accepted frame', value => { value.frame = null; }],
]) {
  test('does not settle from ' + name, async () => {
    const { snapshot } = fixture();
    change(snapshot);
    assert.equal(await readSettledCare(request), false);
  });
}
test('a care exit during the native snapshot request cannot become a terminal signal', async () => {
  const { notch, snapshot } = fixture();
  let release;
  window.__TAURI_INTERNALS__.invoke = () => new Promise(resolve => { release = resolve; });
  const pending = readSettledCare(request);
  notch.dataset.state = 'compact';
  notch.dataset.motionPhase = 'collapsing';
  release(snapshot);
  assert.equal(await pending, false);
});
test('fading, detached, erroneous or invalid baseline states do not settle', async () => {
  const { care, notch } = fixture();
  care.opacity = '0.9';
  assert.equal(await readSettledCare(request), false);
  care.opacity = '1'; notch.isConnected = false;
  assert.equal(await readSettledCare(request), false);
  notch.isConnected = true; notch.error = true;
  assert.equal(await readSettledCare(request), false);
  notch.error = false;
  assert.equal(await readSettledCare({ ...request, baselineEpoch: undefined }), false);
  window.__TAURI_INTERNALS__.invoke = async () => null;
  assert.equal(await readSettledCare(request), false);
});

test('the raster confirmation still belongs to the exact current care commit', async () => {
  const { snapshot, notch } = fixture();
  const page = { evaluate: (fn, args) => fn(args) };
  const expected = { ...request, epoch: 8, sequence: 3 };
  assert.equal(await confirmSettledCare(page, expected), snapshot);
  snapshot.frame.epoch = 9;
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
  snapshot.frame.epoch = 8; snapshot.frame.sequence = 4;
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
  snapshot.frame.sequence = 3; notch.dataset.state = 'compact';
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
});
