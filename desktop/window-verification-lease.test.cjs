const assert = require('node:assert/strict');
const {test} = require('node:test');
const {mkdtempSync, writeFileSync, unlinkSync, rmdirSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {runWindowCheck} = require('./verify-window-geometry.cjs');
const {withWindowVerificationLease} = require('./window-verification-lease.cjs');

test('a geometry command holds the issued host ticket before reaching any page callback', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'yunqi-lease-'));
  const file = join(dir,'42.lease');
  const calls = [];
  const command = (op, id, ...extra) => runWindowCheck(
    [op, '--host-pid=42', '--watch-run=' + id, ...extra],
    async name => { calls.push(name); },
    (pid, run, verify) => withWindowVerificationLease(pid, run, verify, dir));
  t.after(() => rmdirSync(dir));
  await assert.rejects(command('begin-run','never'), {exitCode: 86});
  const ticket = {processId: 42, runId: 'B', generation: '0000000000000002'};
  writeFileSync(file, JSON.stringify(ticket), {flag:'wx'});
  try {
    for (const op of ['begin-run','care-watch','expand','care-unwatch','end-run','care-native-settled','care-confirm','care-snapshot']) {
      await assert.rejects(command(op,'A'), {exitCode: 86});
    }
    await assert.rejects(command('expand','B','--care-owner-pid=99'), /same PID/);
    assert.deepEqual(calls, []);
    await command('begin-run','B','--care-owner-pid=42');
    assert.deepEqual(calls, ['begin-run']);
    await assert.rejects(withWindowVerificationLease(42,'B', async () => {throw Error('recording failed');}, dir), /recording failed/);
    writeFileSync(file, JSON.stringify({...ticket, processId: 99}));
    await assert.rejects(command('begin-run','B'), {exitCode: 86});
    writeFileSync(file, JSON.stringify({...ticket, generation: 'invalid'}));
    await assert.rejects(command('begin-run','B'), /generation/);
    assert.deepEqual(calls, ['begin-run']);
  } finally { unlinkSync(file); }
});
