const {execFileSync, spawnSync} = require('node:child_process');
const {join} = require('node:path');
const {withWindowVerificationLease} = require('./window-verification-lease.cjs');
const {withDebugPage, withOwnedWindowRun} = require('./verify-window-geometry.cjs');

function startDriver(entry, argument, option) {
  const args = ['-NoProfile', '-File', join(__dirname, 'window-verification-entry.ps1'), '-Entry', entry, '-EntryArgument', argument];
  if (entry === 'verify-installed' && option) args.push('-ProcessId', option);
  if (option === '--restored') args.push('-Restored');
  const child = spawnSync('powershell.exe', args, {stdio: 'inherit', windowsHide: true});
  if (child.error) throw child.error;
  if (child.status !== 0) throw Object.assign(Error(`Window verification exited with ${child.status}`), {exitCode: child.status ?? 1});
}

// The public CLI starts the exclusive Windows owner. Its delegated child only reads
// that owner's ticket. Reconnecting to a different WebView cannot establish ownership.
async function runInstalledVerification(entry, args, verify, {start = startDriver, hold = withWindowVerificationLease, openPage = withDebugPage} = {}) {
  const host = args.filter(arg => arg.startsWith('--host-pid='));
  const run = args.filter(arg => arg.startsWith('--watch-run='));
  const [argument, option, ...extra] = args.filter(arg => !host.includes(arg) && !run.includes(arg));
  const holdExpanded = entry === 'verify-installed' && /^[1-9]\d*$/.test(option ?? '');
  const restored = entry === 'verify-pin' && option === '--restored';
  if (!argument || extra.length || (option !== undefined && !holdExpanded && !restored))
    throw Error('Invalid window verification arguments');
  if (!host.length && !run.length) return start(entry, argument, option);
  if (host.length !== 1 || run.length !== 1) throw Error('Both an issued host PID and run ID are required');
  const processId = Number(host[0].slice('--host-pid='.length));
  const runId = run[0].slice('--watch-run='.length);
  if (holdExpanded && Number(option) !== processId) throw Error('Installed verification PID differs from its lease');
  const ticket = {argument, restored, processId, runId};
  const endpoint = entry === 'verify-pin-return' ? undefined : argument;
  await hold(processId, runId, generation => openPage(entry, page =>
    withOwnedWindowRun(page, processId, runId, generation, () => verify(page, ticket)), endpoint));
}

function runNativeChild({processId, runId}, script, args, timeout, execute = execFileSync) {
  const commandArgs = ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, script),
    ...args, '-VerificationHostId', String(processId), '-VerificationRunId', runId];
  const output = execute('powershell.exe', commandArgs, {encoding: 'utf8', windowsHide: true, timeout});
  console.log(output.trim());
}

module.exports = {runInstalledVerification, runNativeChild};
