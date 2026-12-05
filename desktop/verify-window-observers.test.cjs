const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { runWindowCheck } = require('./verify-window-geometry.cjs');

// Each command gets another connection to the same retained document. Only the IPC PID is injected.
function retainedPage() {
  const listeners = new Map();
  const host = { pid: 42, failOnAdd: null };
  const context = vm.createContext({
    performance, innerWidth: 416, innerHeight: 184,
    document: { querySelector: () => null, visibilityState: 'visible' },
    __TAURI_INTERNALS__: { invoke: async () => ({ processId: host.pid }) },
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
  const page = {
    evaluate: (fn, arg) => evaluate(fn, arg, false),
    evaluateHandle: async () => ({ evaluate: (fn, arg) => evaluate(fn, arg, true), dispose: async () => {} }),
    locator: () => ({ ...region, getAttribute: async () => 'expanded', getByRole: () => region }),
  };
  const command = (op, run) => runWindowCheck([op, '--care-owner-pid=42', '--watch-run=' + run], (_op, visit) => visit(page));
  return {
    host, context, command,
    count: () => [...listeners.values()].reduce((sum, handlers) => sum + handlers.size, 0),
    event(name) { for (const fn of listeners.get(name)?.keys() ?? []) fn({ type: name, target: { tagName: 'BUTTON' } }); },
    async install(run) { await command('watch-viewport', run); await command('care-watch', run); },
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
  for (const [op, run] of [['care-unwatch','old'], ['care-ready','new'], ['watch-viewport','new']]) {
    await assert.rejects(view.command(op, run), { exitCode: 86 });
    assert.equal(view.count(), 9);
    assert.equal(view.context.nativeCareInput, oldLog);
  }
  view.host.pid = 42;
  await view.command('care-ready', 'new');
  assert.equal(view.count(), 0);
  await view.install('new');
  await view.command('care-unwatch', 'old');
  assert.equal(view.count(), 9);
  view.event('pointermove');
  assert.equal(oldLog.length, 0);
  assert.equal(view.context.nativeCareInput.length, 1);
  await view.command('check-viewport', 'new');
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
  const legacy = view.context.nativeCareInput = [];
  view.host.pid = 99;
  await assert.rejects(view.command('care-ready', 'replacement'), { exitCode: 86 });
  view.host.pid = 42;
  await assert.rejects(view.command('care-ready', 'replacement'), /Legacy verification listeners/);
  assert.equal(view.context.nativeCareInput, legacy);
  assert.equal(view.count(), 0);
});
