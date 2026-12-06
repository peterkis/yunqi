const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync, existsSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { readSettledCare, readCareSnapshot, assertCarePageOwner, runWindowCheck, confirmSettledCare, captureSettledCare } = require('./verify-window-geometry.cjs');
const slotId = '2026-12-04T11';
const onTime = '2026-12-04T11:02:10+08:00';
const claimWindow = {
  slotId,
  startsAtMs: Date.parse('2026-12-04T11:02:00+08:00'),
  endsBeforeMs: Date.parse('2026-12-04T11:08:00+08:00'),
};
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
  const snapshot = { processId: 42, enabledHour: '2026-12-04T10', claimed: true, clockSource: 'system',
    activeClaim: { slotId, localTime: onTime },
    frame: { epoch: 8, sequence: 3, commit: true, settledCompact: false,
      shape: { width: 372, height: 36, radius: 18, points: [[-7, 0], [379, 0], [372, 36], [0, 36]] } } };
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
const request = { baselineEpoch: 7, processId: 42, claimWindow, clockSource: 'system' };
test('a fresh owner-accepted commit and visible care return the exact native evidence', async () => {
  const { snapshot } = fixture();
  assert.equal(await readSettledCare(request), snapshot);
});
test('a file clock is valid only for the controlled acceptance mode', async () => {
  const { snapshot } = fixture();
  snapshot.clockSource = 'file';
  assert.equal(await readSettledCare({ ...request, clockSource: 'file' }), snapshot);
  assert.equal(await readSettledCare(request), false);
});
for (const [description, activeClaim, accepted] of [
  ['an early claim', { slotId, localTime: '2026-12-04T11:00:30+08:00' }, false],
  ['the millisecond before the window', { slotId, localTime: '2026-12-04T11:01:59.999+08:00' }, false],
  ['the first instant of the window', { slotId, localTime: '2026-12-04T11:02:00+08:00' }, true],
  ['a normal claim', { slotId, localTime: onTime }, true],
  ['the last millisecond of the window', { slotId, localTime: '2026-12-04T11:07:59.999+08:00' }, true],
  ['the excluded end of the window', { slotId, localTime: '2026-12-04T11:08:00+08:00' }, false],
  ['the 13:00 slot', { slotId: '2026-12-04T13', localTime: '2026-12-04T13:02:10+08:00' }, false],
  ['the same hour on a different date', { slotId: '2026-12-05T11', localTime: '2026-12-05T11:02:10+08:00' }, false],
  ['a timestamp that disagrees with its slot', { slotId, localTime: '2026-12-04T13:02:10+08:00' }, false],
  ['a timestamp outside canonical Beijing time', { slotId, localTime: '2026-12-04T03:02:10Z' }, false],
  ['a claim flag without an active claim', null, false],
]) {
  test('terminal care checks its Beijing claim window for ' + description, async () => {
    const { snapshot } = fixture();
    snapshot.activeClaim = activeClaim;
    assert.equal(await readSettledCare(request), accepted ? snapshot : false);
  });
}
test('terminal care requires an explicit acceptance plan', async () => {
  fixture();
  assert.equal(await readSettledCare({ ...request, claimWindow: undefined }), false);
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
  ['a file clock in a wall-clock run', value => { value.clockSource = 'file'; }],
  ['an unconfirmed clock source', value => { delete value.clockSource; }],
  ['missing scheduler readiness', value => { value.enabledHour = null; }],
  ['native claim already dismissed', value => { value.claimed = false; }],
  ['no accepted frame', value => { value.frame = null; }],
  ['missing raster coordinates', value => { delete value.frame.shape.points; }],
  ['empty raster coordinates', value => { value.frame.shape.points = []; }],
  ['malformed raster pair', value => { value.frame.shape.points[0] = [0]; }],
  ['non-finite raster coordinate', value => { value.frame.shape.points[0][0] = Infinity; }],
  ['out-of-bounds raster coordinate', value => { value.frame.shape.points[0][0] = 383; }],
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
  const expected = { ...request, epoch: 8, sequence: 3, claimLocalTime: onTime };
  assert.equal(await confirmSettledCare(page, expected), snapshot);
  snapshot.frame.epoch = 9;
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
  snapshot.frame.epoch = 8; snapshot.frame.sequence = 4;
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
  snapshot.frame.sequence = 3; notch.dataset.state = 'compact';
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
});

test('raster confirmation checks the planned window and the originally captured claim', async () => {
  const { snapshot } = fixture();
  const page = { evaluate: (fn, args) => fn(args) };
  const expected = { ...request, epoch: 8, sequence: 3, claimLocalTime: onTime };
  for (const activeClaim of [
    { slotId, localTime: '2026-12-04T11:00:30+08:00' },
    { slotId: '2026-12-04T13', localTime: '2026-12-04T13:02:10+08:00' },
    { slotId, localTime: '2026-12-04T11:02:11+08:00' },
  ]) {
    snapshot.activeClaim = activeClaim;
    await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
  }
  snapshot.activeClaim = { slotId, localTime: onTime };
  snapshot.clockSource = 'file';
  await assert.rejects(confirmSettledCare(page, expected), /changed or began exiting/);
});

function outputFixture(t, timeoutMs = 1000) {
  const directory = mkdtempSync(join(tmpdir(), 'yunqi-care-terminal-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { ...request, timeoutMs, captureDeadlineMs: Date.now() + timeoutMs, resultPath: join(directory, 'terminal.json') };
}
function noTerminal(output) {
  assert.equal(existsSync(output.resultPath), false);
  assert.equal(existsSync(output.resultPath + '.partial'), false);
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('wall-clock capture debits startup time before the first CDP read', async t => {
  const output = outputFixture(t, 365100);
  const cutoff = output.captureDeadlineMs;
  t.mock.method(Date, 'now', () => cutoff);
  let reads = 0;
  const page = { evaluate: async () => { reads++; return fixture().snapshot; } };
  await assert.rejects(captureSettledCare(page, output), /Timed out waiting/);
  assert.equal(reads, 0);
  noTerminal(output);
});

test('a wall-clock read completing at the absolute cutoff cannot publish terminal evidence', async t => {
  const output = outputFixture(t, 365100);
  let now = output.captureDeadlineMs - 250;
  t.mock.method(Date, 'now', () => now);
  const page = { evaluate: async () => {
    now = output.captureDeadlineMs;
    return fixture().snapshot;
  } };
  await assert.rejects(captureSettledCare(page, output), /Timed out waiting/);
  noTerminal(output);
});

test('a hung first read gets only the time remaining at watcher startup', { timeout: 1500 }, async t => {
  const output = outputFixture(t, 10000);
  t.mock.method(Date, 'now', () => output.captureDeadlineMs - 100);
  const response = deferred();
  let reads = 0;
  const page = { evaluate: () => { reads++; return response.promise; } };
  await assert.rejects(captureSettledCare(page, output), /Timed out waiting/);
  assert.equal(reads, 1);
  response.resolve(fixture().snapshot);
  noTerminal(output);
});

test('only the wall-clock watcher requires an absolute capture deadline', async t => {
  const output = outputFixture(t);
  delete output.captureDeadlineMs;
  const { snapshot } = fixture();
  const page = { evaluate: (fn, args) => fn(args) };
  await assert.rejects(captureSettledCare(page, output), /requires an absolute deadline/);
  noTerminal(output);
  snapshot.clockSource = 'file';
  assert.equal(await captureSettledCare(page, { ...output, clockSource: 'file' }), snapshot);
});

test('the production capture waits for async false reads and writes only the eventual accepted frame', { timeout: 3000 }, async t => {
  const { snapshot } = fixture();
  const output = outputFixture(t);
  const started = [deferred(), deferred(), deferred()];
  const response = [deferred(), deferred(), deferred()];
  let reads = 0;
  window.__TAURI_INTERNALS__.invoke = async () => {
    const index = reads++;
    noTerminal(output);
    started[index].resolve();
    return response[index].promise;
  };
  const page = { evaluate: (fn, args) => fn(args) };
  const pending = captureSettledCare(page, output);
  await started[0].promise;
  noTerminal(output);
  response[0].resolve(null);
  await started[1].promise;
  noTerminal(output);
  response[1].resolve({ ...snapshot, claimed: false });
  await started[2].promise;
  noTerminal(output);
  response[2].resolve(snapshot);
  assert.equal(await pending, snapshot);
  assert.equal(reads, 3);
  assert.deepEqual(JSON.parse(readFileSync(output.resultPath, 'utf8')), snapshot);
  assert.equal(existsSync(output.resultPath + '.partial'), false);
});

test('an always-false native read exhausts the deadline without a success file', async t => {
  fixture();
  const output = outputFixture(t, 180);
  let reads = 0;
  window.__TAURI_INTERNALS__.invoke = async () => { reads++; return null; };
  const page = { evaluate: (fn, args) => fn(args) };
  await assert.rejects(captureSettledCare(page, output), /Timed out waiting/);
  assert.ok(reads >= 1);
  const completedReads = reads;
  await delay(120);
  assert.equal(reads, completedReads, 'the timed-out polling loop must stop');
  noTerminal(output);
});

test('a hung evaluate is bounded and a late valid frame cannot write after timeout', async t => {
  const { snapshot } = fixture();
  const output = outputFixture(t, 40);
  const response = deferred();
  let reads = 0;
  window.__TAURI_INTERNALS__.invoke = () => { reads++; return response.promise; };
  const page = { evaluate: (fn, args) => fn(args) };
  await assert.rejects(captureSettledCare(page, output), /Timed out waiting/);
  noTerminal(output);
  response.resolve(snapshot);
  await delay(120);
  assert.equal(reads, 1, 'late evaluation must not restart polling');
  noTerminal(output);
});

test('a successful capture followed by an unresponsive host fails confirmation within its deadline', { timeout: 1500 }, async t => {
  fixture();
  const page = { evaluate: (fn, args) => fn(args) };
  const captured = await captureSettledCare(page, outputFixture(t));
  const response = deferred();
  window.__TAURI_INTERNALS__.invoke = () => response.promise;
  await assert.rejects(confirmSettledCare(page, {
    ...request, epoch: captured.frame.epoch, sequence: captured.frame.sequence, claimLocalTime: onTime, timeoutMs: 50,
  }), /Timed out confirming the native care frame/);
  response.resolve(captured);
});

test('the preflight owner snapshot returns promptly or rejects a hung host within its deadline', { timeout: 1500 }, async () => {
  const { snapshot } = fixture();
  const page = { evaluate: fn => fn() };
  assert.equal(await readCareSnapshot(page, 500), snapshot);
  const response = deferred();
  window.__TAURI_INTERNALS__.invoke = () => response.promise;
  await assert.rejects(readCareSnapshot(page, 50), /Timed out reading the native care snapshot/);
  response.resolve(snapshot);
});

test('each care window action requires a fresh PID from its selected page', async () => {
  const { snapshot } = fixture();
  const page = { evaluate: fn => fn() };
  await assertCarePageOwner(page, 42);
  snapshot.processId = 99;
  await assert.rejects(assertCarePageOwner(page, 42), {
    exitCode: 86, message: /does not belong.*expected PID 42, observed PID 99/,
  });
  for (const processId of ['42', undefined, 0]) {
    snapshot.processId = processId;
    await assert.rejects(assertCarePageOwner(page, 42), error =>
      error.exitCode === undefined && /native process ID/.test(error.message));
  }
  window.__TAURI_INTERNALS__.invoke = async () => { throw Error('unavailable owner'); };
  await assert.rejects(assertCarePageOwner(page, 42), error =>
    error.exitCode === undefined && /unavailable owner/.test(error.message));
});

test('an invalid care owner argument rejects before reading the page', async () => {
  const page = { evaluate: () => assert.fail('must reject before communicating with the page') };
  for (const target of [0, -1, NaN, Infinity]) {
    await assert.rejects(assertCarePageOwner(page, target), /positive native process ID/);
  }
});

test('care-ready requires an explicit PID before it can inspect or restore a workbench', async () => {
  await assert.rejects(runWindowCheck(['care-ready'], (_op, check) => check({})), /positive native process ID/);
});

test('care-snapshot distinguishes a missing host reply from a failure to publish acquired evidence', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'notch-care-readiness-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const snapshot = { processId: 42, clockSource: 'system' };
  let reads = 0;
  const check = (path, read, ...flags) => runWindowCheck(
    ['care-snapshot', path, '--watch-run=snapshot', ...(flags.length ? flags : ['--host-pid=42'])],
    (_op, visit) => visit({ evaluate: async () => { reads++; return read(); } }),
    (_pid, _id, visit) => visit('0000000000000001'));
  const good = join(dir, 'valid.json');
  await check(good, () => snapshot, '--care-owner-pid=42');
  assert.deepEqual(JSON.parse(readFileSync(good, 'utf8')), snapshot);
  const missing = join(dir, 'no-reply.json');
  await assert.rejects(check(missing, () => snapshot, '--care-owner-pid=99'), { exitCode: 86 });
  assert.equal(existsSync(missing), false);
  await assert.rejects(check(missing, () => ({processId: 99})), { exitCode: 86 });
  assert.equal(existsSync(missing), false);
  for (const read of [() => { throw Error('no host reply'); }, () => undefined, () => ({ processId: '42' }), () => new Promise(() => {})]) {
    await assert.rejects(check(missing, read), { exitCode: 87 });
    assert.equal(existsSync(missing), false);
  }
  for (const stage of ['write', 'rename']) {
    const path = join(dir, stage + '.json');
    mkdirSync(stage === 'write' ? path + '.partial' : path);
    await assert.rejects(check(path, () => snapshot), error =>
      error.exitCode === undefined && /persist.*PID 42/.test(error.message) && error.message.includes(path));
  }
  assert.equal(reads, 9);
});

test('an evaluate error rejects capture without a terminal file', async t => {
  fixture();
  const output = outputFixture(t);
  window.__TAURI_INTERNALS__.invoke = async () => { throw Error('native snapshot unavailable'); };
  const page = { evaluate: (fn, args) => fn(args) };
  await assert.rejects(captureSettledCare(page, output), /native snapshot unavailable/);
  noTerminal(output);
});

test('a truthy non-object cannot become a terminal file', async t => {
  const output = outputFixture(t);
  const page = { evaluate: async () => true };
  await assert.rejects(captureSettledCare(page, output), /Invalid native terminal evidence/);
  noTerminal(output);
});
