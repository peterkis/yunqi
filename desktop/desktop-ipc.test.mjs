import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('./src-tauri/src/desktop-ipc.js', import.meta.url), 'utf8');
function init(send, reject = assert.fail) {
  const bridge = { runCallback: reject };
  runInNewContext(source.replace('__INVOKE_KEY__', '"fixture-integrity-value"'), {
    window: { __TAURI_INTERNALS__: bridge, ipc: { postMessage: send } },
  });
  return bridge.postMessage;
}

test('local command transport keeps the Tauri envelope and callback ids for JSON requests', () => {
  const delivered = [];
  const send = init(message => delivered.push(JSON.parse(message)));
  assert(!send.toString().includes('fixture-integrity-value'));
  for (const [cmd, payload] of [
    ['calculate', { request: { method: 'GET', path: '/api/v1/yunqi/current' } }],
    ['set_notch_frame', { frame: { sequence: 23, commit: false } }],
    ['plugin:event|listen', { event: 'notch-care', handler: 84 }],
  ]) {
    const options = { headers: { 'X-Name': 'fixture' } };
    send({ cmd, callback: 10, error: 11, payload, options });
    assert.deepEqual(delivered.pop(), {
      cmd, callback: 10, error: 11, payload, __TAURI_INVOKE_KEY__: 'fixture-integrity-value',
      options: { ...options, customProtocolIpcBlocked: true },
    });
    assert.equal(delivered.length, 0);
    assert.equal(options.customProtocolIpcBlocked, undefined);
  }
});

test('send failure rejects exactly once without retrying the command or exposing request text', () => {
  const failures = [];
  let sends = 0;
  const send = init(() => { sends++; throw new Error('confidential'); }, (...args) => failures.push(args));
  send({ cmd: 'calculate', callback: 2, error: 3, payload: {} });
  assert.equal(sends, 1);
  assert.deepEqual(failures, [[3, '本地通信失败']]);
});
