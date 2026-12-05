const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { runWindowCheck } = require('./verify-window-geometry.cjs');
const {recordingHostTickets} = require('./window-verification-lease.fixture.cjs');

// Each command gets another connection to the same retained document. Only the IPC PID is injected.
function retainedPage() {
  const listeners = new Map();
  const host = { pid: 42, failOnAdd: null };
  const context = vm.createContext({
    performance, innerWidth: 416, innerHeight: 184,
    document: { querySelector: () => null, visibilityState: 'visible' },
    __TAURI_INTERNALS__: { invoke: async () => { await host.beforeSnapshot?.(); return { processId: host.pid }; } },
    addEventListener(name, callback, capture = false) {
      if (host.failOnAdd === name) throw Error('fixture registration failed');
      if (!listeners.has(name)) listeners.set(name, new Map());
      listeners.get(name).set(callback, capture);
    },
    removeEventListener(name, callback, capture = false) {
      const registered = listeners.get(name);
      if (registered?.get(callback) === capture) registered.delete(callback);
    },
  });
  vm.runInContext('globalThis.window = globalThis', context);
  const evaluate = (fn, arg, handle) => {
    context.argument = arg;
    return vm.runInContext('(' + fn.toString() + ')(' + (handle ? 'window, ' : '') + 'argument)', context);
  };
  const region = { waitFor: async () => {} };
  const viewHandle = () => ({
    evaluate(fn, arg) {
      const result = evaluate(fn, arg, true);
      if (arg?.action === 'begin' && result?.busy) host.onBusy?.();
      return result;
    },
    dispose: async () => {},
  });
  const page = {
    evaluate: (fn, arg) => evaluate(fn, arg, false),
    evaluateHandle: async () => viewHandle(),
    getByRole: () => ({ ...region, elementHandle: async () => ({
      evaluateHandle: async () => viewHandle(), click: () => host.click(), dispose: async () => {},
    }) }),
    locator: () => ({ ...region, getAttribute: async () => 'expanded', getByRole: () => region }),
  };
  const tickets = recordingHostTickets(42);
  const commandArgs = args => runWindowCheck(args, (_op, visit) => visit(page), tickets.replay);
  const command = (op, run) => {
    if (op === 'begin-run') tickets.issue(run);
    return commandArgs([op, '--care-owner-pid=42', '--watch-run=' + run]);
  };
  tickets.issue('standalone');
  const standalone = op => commandArgs([op, '--host-pid=42', '--watch-run=standalone']);
  return {
    host, context, command, commandArgs, standalone, issue: tickets.issue,
    count: () => [...listeners.values()].reduce((sum, handlers) => sum + handlers.size, 0),
    event(name) { for (const fn of listeners.get(name)?.keys() ?? []) fn({ type: name, target: { tagName: 'BUTTON' } }); },
    async install(run) { await command('begin-run', run); await command('watch-viewport', run); await command('care-watch', run); },
  };
}

test('skipped and successful care runs leave zero listeners and only the live run logs a pointer move', async () => {
  const view = retainedPage();
  await view.install('first');
  const first = view.context.nativeCareInput;
  assert.equal(view.count(), 9);
  await view.command('care-unwatch', 'first');
  assert.equal(view.count(), 0);
  await view.install('second');
  const second = view.context.nativeCareInput;
  await view.command('care-watch', 'second');
  assert.equal(view.context.nativeCareInput, second);
  assert.equal(view.count(), 9);
  view.event('pointermove');
  assert.deepEqual([first.length, second.length], [0, 1]);
  await view.command('care-unwatch-input', 'second');
  assert.equal(view.count(), 1, 'viewport still covers all hover boundaries');
  await view.command('check-viewport', 'second');
  assert.equal(view.count(), 0);
  assert.equal(view.context.nativeCareInput, undefined);
  view.event('pointermove');
  assert.equal(second.length, 1);
});

test('only a verified returning owner can retire an abandoned run, and delayed disposal cannot stop its successor', async () => {
  const view = retainedPage();
  await view.install('old');
  const oldLog = view.context.nativeCareInput;
  view.host.pid = 99;
  for (const [op, run] of [['care-unwatch','old'], ['begin-run','new'], ['care-ready','new'], ['watch-viewport','new']]) {
    await assert.rejects(view.command(op, run), { exitCode: 86 });
    assert.equal(view.count(), 9);
    assert.equal(view.context.nativeCareInput, oldLog);
  }
  view.host.pid = 42;
  await view.command('begin-run', 'new');
  await view.command('care-ready', 'new');
  assert.equal(view.count(), 0);
  await view.install('new');
  await assert.rejects(view.standalone('expand'), {exitCode: 86});
  await assert.rejects(view.commandArgs(['expand','--care-owner-pid=42']), /run ID/);
  await assert.rejects(view.commandArgs(['expand','--watch-run=new']), /process ID/);
  await view.command('care-unwatch', 'old');
  for (const op of ['watch-viewport','care-watch','expand','collapse','standard-motion','care-ready','check-viewport','begin-run']) {
    await assert.rejects(view.command(op, 'old'), {exitCode: 86});
  }
  assert.equal(view.count(), 9);
  view.event('pointermove');
  assert.equal(oldLog.length, 0);
  assert.equal(view.context.nativeCareInput.length, 1);
  await view.command('check-viewport', 'new');
  await view.command('end-run', 'new');
  await assert.rejects(view.command('begin-run','new'), {exitCode: 86});
  await assert.rejects(view.command('watch-viewport','old'), {exitCode: 86});
  await assert.rejects(view.command('expand','new'), {exitCode: 86});
  assert.equal(view.count(), 0);
});

test('takeover waits for a dispatched click, and a superseded connection cannot dispatch another', async () => {
  const view = retainedPage();
  await view.install('first');
  const entered = Promise.withResolvers(), resume = Promise.withResolvers(), contended = Promise.withResolvers();
  const actions = [];
  view.host.onBusy = contended.resolve;
  view.host.click = async () => {
    entered.resolve();
    await resume.promise;
    actions.push(view.context.__yunqiCareWatch.runId);
    view.event('focusin');
  };
  const oldLog = view.context.nativeCareInput;
  const click = view.command('collapse','first');
  await entered.promise;
  const begin = view.command('begin-run','second');
  try {
    await contended.promise;
    assert.equal(view.context.nativeCareInput, oldLog);
  } finally { resume.resolve(); }
  await Promise.all([click.catch(error => assert.equal(error.exitCode, 86)), begin]);
  await view.install('second');
  await assert.rejects(view.command('collapse','first'), {exitCode: 86});
  assert.deepEqual(actions, ['first']);
  assert.deepEqual([oldLog.length, view.context.nativeCareInput.length], [1, 0]);
  await view.command('end-run','second');
  assert.equal(view.count(), 0);
});

test('partial installs and failed viewport assertions dispose all callbacks and preserve the failure', async () => {
  const view = retainedPage();
  view.host.failOnAdd = 'focusout';
  await assert.rejects(view.install('failed'), /registration failed/);
  assert.equal(view.count(), 0);
  assert.equal(view.context.nativeCareInput, undefined);
  view.host.failOnAdd = null;
  await view.install('resized');
  view.context.innerHeight++;
  view.event('resize');
  view.context.innerHeight--;
  await assert.rejects(view.command('check-viewport', 'resized'), /resized during hover/);
  assert.equal(view.count(), 0);
  await view.command('care-unwatch', 'resized');
  assert.equal(view.count(), 0);
});

test('a pre-upgrade page with unremovable anonymous callbacks cannot certify a clean run', async () => {
  const view = retainedPage();
  view.issue('replacement');
  const legacy = view.context.nativeCareInput = [];
  view.host.pid = 99;
  await assert.rejects(view.command('care-ready', 'replacement'), { exitCode: 86 });
  view.host.pid = 42;
  await assert.rejects(view.command('begin-run', 'replacement'), /Legacy verification listeners/);
  await assert.rejects(view.command('care-ready', 'replacement'), /Legacy verification listeners/);
  assert.equal(view.context.nativeCareInput, legacy);
  assert.equal(view.count(), 0);
});

test('standalone controls work on an idle page and cannot bypass an active run', async () => {
  const view = retainedPage();
  let clicks = 0;
  view.host.click = async () => { clicks++; };
  await view.standalone('collapse');
  await view.install('owned');
  await assert.rejects(view.standalone('collapse'), {exitCode: 86});
  await view.command('end-run','owned');
  await view.standalone('collapse');
  assert.equal(clicks, 2);
});

test('a never-registered earlier begin cannot replace the newer run or revive after it ends', async () => {
  const view = retainedPage();
  view.issue('A'); // admitted first, its begin has not reached this document
  await view.install('B');
  const log = view.context.nativeCareInput;
  await assert.rejects(view.command('begin-run','A'), {exitCode: 86});
  for (const op of ['expand','watch-viewport','care-watch'])
    await assert.rejects(view.command(op,'A'), {exitCode: 86});
  for (const op of ['care-unwatch','end-run']) await view.command(op,'A');
  assert.equal(view.context.__yunqiCareWatch.runId, 'B');
  assert.equal(view.count(), 9);
  assert.equal(view.context.nativeCareInput, log);
  assert.equal(log.length, 0);
  await view.command('end-run','B');
  await assert.rejects(view.command('begin-run','A'), {exitCode: 86});
  assert.equal(view.count(), 0);
  await view.install('C');
  await view.command('end-run','C');
});

test('the first registration also checks issuance order after an asynchronous PID read', {timeout: 3000}, async () => {
  const view = retainedPage();
  const reading = Promise.withResolvers(), resume = Promise.withResolvers();
  view.host.beforeSnapshot = () => {
    view.host.beforeSnapshot = undefined;
    reading.resolve();
    return resume.promise;
  };
  const late = assert.rejects(view.command('begin-run','A'), {exitCode: 86});
  try {
    await reading.promise;
    await view.install('B');
  } finally { resume.resolve(); }
  await late;
  assert.equal(view.context.__yunqiCareWatch.runId, 'B');
  assert.equal(view.context.nativeCareInput.length, 0);
  assert.equal(view.count(), 9);
  await view.command('end-run','B');
  assert.equal(view.count(), 0);
});
