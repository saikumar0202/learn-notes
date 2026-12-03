// Unit tests, including Windows-only branches (exercised with platform = 'win32').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  exePath, expandArgs, fileNameFor, variantsFor, validateEntry, loadRegistry,
  parseVersion, compareVersions, Registry,
} from '../lib/registry.mjs';
import { taskkillArgs, killTree, spawnOptions } from '../lib/exec.mjs';
import { buildEnv } from '../lib/env.mjs';
import { normalizeArgs, RunnerError, createQueue } from '../lib/runner.mjs';

const entries = loadRegistry();
const byId = (id) => entries.find((e) => e.id === id);

test('exe name: .exe on Windows, none on POSIX', () => {
  assert.equal(exePath('C:\\Temp\\learn-runner-ab12', 'win32'), 'C:\\Temp\\learn-runner-ab12\\main.exe');
  assert.equal(exePath('/tmp/learn-runner-ab12', 'linux'), '/tmp/learn-runner-ab12/main');
  assert.equal(exePath('/tmp/x', 'darwin'), '/tmp/x/main');
});

test('taskkill args kill the whole tree forcefully', () => {
  assert.deepEqual(taskkillArgs(1234), ['/pid', '1234', '/T', '/F']);
});

test('killTree on win32 calls taskkill without a shell, hidden', () => {
  const calls = [];
  const fakeSpawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return new EventEmitter(); };
  killTree({ pid: 4321, kill() {} }, 'win32', fakeSpawn);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'taskkill');
  assert.deepEqual(calls[0].args, ['/pid', '4321', '/T', '/F']);
  assert.equal(calls[0].opts.shell, false);
  assert.equal(calls[0].opts.windowsHide, true);
});

test('killTree on win32 falls back to child.kill if taskkill cannot start', () => {
  let killed = null;
  const fakeSpawn = () => { const e = new EventEmitter(); queueMicrotask(() => e.emit('error', new Error('ENOENT'))); return e; };
  killTree({ pid: 1, kill(sig) { killed = sig; } }, 'win32', fakeSpawn);
  return new Promise((r) => setImmediate(() => { assert.equal(killed, 'SIGKILL'); r(); }));
});

test('spawn options: no shell, hidden window, detached only on POSIX', () => {
  const w = spawnOptions({ cwd: 'C:\\t', env: {}, platform: 'win32' });
  assert.equal(w.shell, false); assert.equal(w.windowsHide, true); assert.equal(w.detached, false);
  const l = spawnOptions({ cwd: '/t', env: {}, platform: 'linux' });
  assert.equal(l.shell, false); assert.equal(l.detached, true);
});

test('minimal env: Windows keys are case-insensitive, secrets are dropped', () => {
  const src = { Path: 'C:\\Windows;C:\\node', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\sai', TEMP: 'C:\\T', AWS_SECRET_ACCESS_KEY: 'x', LOCALAPPDATA: 'C:\\L' };
  const env = buildEnv({ passEnv: ['LOCALAPPDATA'], env: { A: '1' } }, src, 'win32');
  assert.equal(env.PATH, 'C:\\Windows;C:\\node');
  assert.equal(env.SystemRoot, 'C:\\Windows');
  assert.equal(env.HOME, 'C:\\Users\\sai');
  assert.equal(env.LOCALAPPDATA, 'C:\\L');
  assert.equal(env.DOTNET_CLI_TELEMETRY_OPTOUT, '1');
  assert.equal(env.DOTNET_NOLOGO, '1');
  assert.equal(env.A, '1');
  assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
  // POSIX is case-sensitive
  assert.equal(buildEnv({}, { Path: '/x' }, 'linux').PATH, undefined);
});

test('python variants: python then py -3 on Windows, python3 first elsewhere', () => {
  const win = variantsFor(byId('python'), 'win32');
  assert.deepEqual(win[0].detect, ['python', '--version']);
  assert.deepEqual(win[1].run, ['py', '-3', '-u', '{file}']);
  const lin = variantsFor(byId('python'), 'linux');
  assert.deepEqual(lin[0].detect, ['python3', '--version']);
  assert.ok(lin.every((v) => !v.os || v.os.includes('linux')));
  assert.equal(lin[0].env.PYTHONIOENCODING, 'utf-8'); // entry-level fields inherited
});

test('placeholders are expanded per argument, never joined into a shell string', () => {
  const argv = expandArgs(['gcc', '-o', '{exe}', '{file}', 'x{dir}y', '{unknown}'], { exe: 'C:\\a b\\main.exe', file: 'C:\\a b\\main.c', dir: 'D' });
  assert.deepEqual(argv, ['gcc', '-o', 'C:\\a b\\main.exe', 'C:\\a b\\main.c', 'xDy', '{unknown}']);
});

test('java file name follows public class', () => {
  const j = byId('java');
  assert.equal(fileNameFor(j, 'public class Hello {\n public static void main(String[] a){} }'), 'Hello.java');
  assert.equal(fileNameFor(j, 'public final class Greeter { }'), 'Greeter.java');
  assert.equal(fileNameFor(j, 'class Main2 { }'), 'Main.java');
  assert.equal(fileNameFor(byId('python'), 'print(1)'), 'main.py');
});

test('versions', () => {
  assert.deepEqual(parseVersion('openjdk version "21.0.13.1" 2026'), [21, 0, 13]);
  assert.deepEqual(parseVersion('v24.1'), [24, 1, 0]);
  assert.equal(parseVersion('nothing'), null);
  assert.equal(compareVersions([9, 0, 300], [10, 0, 0]), -1);
  assert.equal(compareVersions([10, 0, 100], [10, 0, 0]), 1);
});

test('registry: every shipped entry is valid and has the required ids', () => {
  const ids = entries.map((e) => e.id);
  for (const id of ['javascript', 'typescript', 'python', 'java', 'c', 'cpp', 'csharp', 'go', 'rust', 'powershell']) assert.ok(ids.includes(id), id);
  for (const e of entries) assert.equal(validateEntry(e), null, e.id);
  assert.equal(byId('csharp').minVersion, '10.0.0');
  assert.deepEqual(byId('csharp').run, ['dotnet', 'run', '{file}']);
});

test('validateEntry rejects shell strings and bad file names', () => {
  assert.match(validateEntry({ id: 'k', label: 'K', file: 'a.kt', detect: 'kotlinc -version', run: ['x'] }), /detect/);
  assert.match(validateEntry({ id: 'k', label: 'K', file: '../a.kt', detect: ['x'], run: ['x'] }), /file/);
  assert.equal(validateEntry({ id: 'k', label: 'K', file: 'main.kt', detect: ['x'], run: ['x'] }), null);
});

test('override file adds, replaces and disables languages', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lr-test-'));
  try {
    const f = path.join(dir, 'my-languages.json');
    writeFileSync(f, JSON.stringify({ languages: [
      { id: 'kotlin', label: 'Kotlin', fence: ['kotlin', 'kt'], file: 'main.kt', detect: ['kotlinc', '-version'], compile: ['kotlinc', '{file}', '-include-runtime', '-d', '{dir}/main.jar'], run: ['java', '-jar', '{dir}/main.jar'] },
      { id: 'powershell', disabled: true },
      { id: 'python', label: 'My Python', file: 'main.py', detect: ['python3', '--version'], run: ['python3', '{file}'] },
      { id: 'broken', label: 'x' },
    ] }));
    const logs = [];
    const list = loadRegistry({ overridePath: f, log: (m) => logs.push(m) });
    const ids = list.map((e) => e.id);
    assert.ok(ids.includes('kotlin'));
    assert.ok(!ids.includes('powershell'));
    assert.equal(list.find((e) => e.id === 'python').label, 'My Python');
    assert.ok(!ids.includes('broken'));
    assert.ok(logs.some((m) => m.includes('broken')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('registry find by id or fence alias', () => {
  const r = new Registry({ entries });
  assert.equal(r.find('py').id, 'python');
  assert.equal(r.find('C++').id, 'cpp');
  assert.equal(r.find('JS').id, 'javascript');
  assert.equal(r.find('cobol'), undefined);
});

test('OS-only language reports a reason', async () => {
  const r = new Registry({ entries: [{ id: 'winonly', label: 'W', file: 'a.bat', detect: ['x'], run: ['x'], os: ['win32'] }], platform: 'linux' });
  const [l] = await r.listLanguages();
  assert.equal(l.available, false);
  assert.match(l.reason, /not supported on linux/);
});

test('detection is cached for 60 s', async () => {
  let t = 0;
  const r = new Registry({ entries: [byId('javascript')], now: () => t });
  const a = r.detectAll(); t = 59_000; const b = r.detectAll();
  assert.equal(a, b);
  t = 61_000; assert.notEqual(r.detectAll(), b);
  await Promise.all([a, r.detectAll()]);
});

test('argument validation', () => {
  assert.throws(() => normalizeArgs({ code: 'x' }), RunnerError);
  assert.throws(() => normalizeArgs({ language: 'js', code: 'x'.repeat(100 * 1024 + 1) }), /too large/);
  assert.throws(() => normalizeArgs({ language: 'js', code: '', stdin: 'x'.repeat(100 * 1024 + 1) }), /stdin is too large/);
  assert.throws(() => normalizeArgs({ language: 'js', code: '', timeoutMs: -1 }), /timeoutMs/);
  assert.equal(normalizeArgs({ language: 'js', code: '' }).timeoutMs, 10_000);
  assert.equal(normalizeArgs({ language: 'js', code: '', timeoutMs: 999_999 }).timeoutMs, 30_000);
  // multi-byte characters count as bytes
  assert.throws(() => normalizeArgs({ language: 'js', code: '\u00e9'.repeat(60 * 1024) }), /too large/);
});

test('queue runs tasks one at a time, even after a failure', async () => {
  const q = createQueue();
  let active = 0; let maxActive = 0; const order = [];
  const task = (n, fail) => async () => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 10));
    order.push(n); active--;
    if (fail) throw new Error('x');
    return n;
  };
  const ps = [q(task(1)), q(task(2, true)), q(task(3))];
  const res = await Promise.allSettled(ps);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(maxActive, 1);
  assert.equal(res[1].status, 'rejected');
});

test('too-old tool is unavailable with the minVersion reason (e.g. .NET 9)', async () => {
  const fakeDotnet = { id: 'csharp', label: 'C#', file: 'Program.cs', detect: ['{node}', '-e', 'console.log("9.0.300")'], minVersion: '10.0.0', minVersionReason: '.NET SDK 10 or newer is needed', run: ['x'] };
  const [l] = await new Registry({ entries: [fakeDotnet] }).listLanguages();
  assert.equal(l.available, false);
  assert.equal(l.version, '9.0.300');
  assert.match(l.reason, /\.NET SDK 10 or newer is needed \(found 9\.0\.300\)/);
  const [ok] = await new Registry({ entries: [{ ...fakeDotnet, detect: ['{node}', '-e', 'console.log("10.0.100")'] }] }).listLanguages();
  assert.equal(ok.available, true);
});
