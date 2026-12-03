// End-to-end tests: start server.mjs over stdio with the official SDK client.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const SERVER = fileURLToPath(new URL('../server.mjs', import.meta.url));
const tmp = mkdtempSync(path.join(os.tmpdir(), 'lr-e2e-'));
let client;
let languages;

const call = (name, args = {}) => client.callTool({ name, arguments: args });
async function run(args) {
  const res = await call('run_code', { timeoutMs: 30000, ...args });
  assert.ok(!res.isError, `unexpected tool error: ${res.content?.[0]?.text}`);
  return JSON.parse(res.content[0].text);
}
const has = (id) => languages.find((l) => l.id === id)?.available;

before(async () => {
  const env = { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp };
  client = new Client({ name: 'learn-runner-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env, stderr: 'ignore' }));
  const res = await call('list_languages');
  languages = JSON.parse(res.content[0].text).languages;
});

after(async () => {
  await client?.close();
  rmSync(tmp, { recursive: true, force: true });
});

test('tools are listed with the expected annotations', async () => {
  const { tools } = await client.listTools();
  const list = tools.find((t) => t.name === 'list_languages');
  const runCode = tools.find((t) => t.name === 'run_code');
  assert.equal(list.annotations.readOnlyHint, true);
  assert.equal(runCode.annotations.readOnlyHint, false);
  assert.equal(runCode.annotations.destructiveHint, false);
  assert.equal(runCode.annotations.openWorldHint, false);
  assert.deepEqual(runCode.inputSchema.required, ['language', 'code']);
});

test('list_languages shape', () => {
  assert.ok(languages.length >= 10);
  for (const l of languages) {
    assert.deepEqual(Object.keys(l).sort(), ['available', 'fence', 'id', 'label', 'reason', 'version']);
    assert.equal(typeof l.available, 'boolean');
    assert.ok(Array.isArray(l.fence));
    if (l.available) assert.equal(l.reason, null); else assert.equal(typeof l.reason, 'string');
  }
  assert.ok(has('javascript'), 'javascript must be available');
  assert.ok(has('python'), 'python must be available');
});

const HELLO = {
  javascript: { code: 'const fs = require("fs"); const s = fs.readFileSync(0, "utf8"); console.log("hello javascript " + s.trim());' },
  typescript: { code: 'import { readFileSync } from "node:fs";\nconst s: string = readFileSync(0, "utf8");\nconsole.log(`hello typescript ${s.trim()}`);' },
  python: { code: 'import sys\nprint("hello python " + sys.stdin.read().strip())' },
  java: { code: 'import java.util.Scanner;\npublic class Hello {\n  public static void main(String[] a) {\n    Scanner s = new Scanner(System.in);\n    System.out.println("hello java " + s.nextLine());\n  }\n}' },
  c: { code: '#include <stdio.h>\nint main(void){ char b[64]; if(!fgets(b,64,stdin)) return 1; printf("hello c %s", b); return 0; }' },
  cpp: { code: '#include <iostream>\n#include <string>\n#include <ranges>\nint main(){ std::string s; std::getline(std::cin, s); std::cout << "hello cpp " << s << "\\n"; }' },
  csharp: { code: 'var s = Console.ReadLine();\nConsole.WriteLine($"hello csharp {s}");' },
  go: { code: 'package main\nimport ("bufio";"fmt";"os")\nfunc main(){ r := bufio.NewReader(os.Stdin); s, _ := r.ReadString(\'\\n\'); fmt.Print("hello go " + s) }' },
  rust: { code: 'use std::io::Read;\nfn main(){ let mut s = String::new(); std::io::stdin().read_to_string(&mut s).unwrap(); println!("hello rust {}", s.trim()); }' },
  powershell: { code: '$s = [Console]::In.ReadToEnd().Trim()\nWrite-Output "hello powershell $s"' },
};

for (const [id, { code }] of Object.entries(HELLO)) {
  test(`run_code ${id} with stdin`, async (t) => {
    if (!has(id)) { t.skip(`${id} not installed here`); return; }
    const r = await run({ language: id, code, stdin: 'world\n' });
    assert.equal(r.exitCode, 0, r.stderr);
    assert.equal(r.stdout.trim(), `hello ${id} world`);
    assert.equal(r.timedOut, false);
    assert.equal(r.truncated, false);
    assert.equal(r.language, id);
    assert.equal(typeof r.durationMs, 'number');
    assert.deepEqual(Object.keys(r).sort(), ['durationMs', 'exitCode', 'language', 'stderr', 'stdout', 'timedOut', 'truncated']);
  });
}

test('fence aliases work (py, js)', async () => {
  assert.equal((await run({ language: 'py', code: 'print(2+3)' })).stdout, '5\n');
  assert.equal((await run({ language: 'JS', code: 'console.log(6*7)' })).language, 'javascript');
});

test('non-zero exit code and stderr are reported', async () => {
  const r = await run({ language: 'python', code: 'import sys\nprint("oops", file=sys.stderr)\nsys.exit(3)' });
  assert.equal(r.exitCode, 3);
  assert.equal(r.stderr, 'oops\n');
});

test('timeout kills an infinite loop', async () => {
  const r = await run({ language: 'javascript', code: 'while (true) {}', timeoutMs: 1500 });
  assert.equal(r.timedOut, true);
  assert.equal(r.exitCode, null);
  assert.ok(r.durationMs >= 1400 && r.durationMs < 6000, `durationMs ${r.durationMs}`);
});

test('timeout kills the whole process tree (child processes too)', { skip: process.platform === 'win32' }, async () => {
  const code = [
    'import subprocess, sys, time',
    'p = subprocess.Popen(["sleep", "300"])',
    'print(p.pid, flush=True)',
    'while True: time.sleep(1)',
  ].join('\n');
  const r = await run({ language: 'python', code, timeoutMs: 1500 });
  assert.equal(r.timedOut, true);
  const pid = Number(r.stdout.trim());
  assert.ok(pid > 0);
  // gone, or a zombie waiting to be reaped (killed but not yet collected)
  const dead = () => {
    try { process.kill(pid, 0); } catch { return true; }
    try { return /\)\s+Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return true; }
  };
  for (let i = 0; i < 20 && !dead(); i++) await new Promise((res) => setTimeout(res, 100));
  assert.ok(dead(), 'grandchild sleep process should be killed');
});

test('stdout is capped at 64 KB with truncated flag', async () => {
  const r = await run({ language: 'python', code: 'print("x" * 200000)' });
  assert.equal(r.truncated, true);
  assert.equal(Buffer.byteLength(r.stdout), 64 * 1024);
  assert.equal(r.exitCode, 0);
});

test('stderr is capped too', async () => {
  const r = await run({ language: 'javascript', code: 'process.stderr.write("e".repeat(100000))' });
  assert.equal(r.truncated, true);
  assert.equal(Buffer.byteLength(r.stderr), 64 * 1024);
});

test('endless printing is stopped early, not at the timeout', async () => {
  const r = await run({ language: 'python', code: 'while True: print("spam" * 100)', timeoutMs: 20000 });
  assert.equal(r.truncated, true);
  assert.ok(r.durationMs < 15000, `durationMs ${r.durationMs}`);
  assert.match(r.stderr, /output limit exceeded/);
});

test('program without stdin gets EOF instead of hanging', async () => {
  const r = await run({ language: 'python', code: 'import sys\nprint(repr(sys.stdin.read()))', timeoutMs: 5000 });
  assert.equal(r.timedOut, false);
  assert.equal(r.stdout, "''\n");
});

test('compile errors are reported (C)', async (t) => {
  if (!has('c')) { t.skip('gcc not installed'); return; }
  const r = await run({ language: 'c', code: 'int main(void) { return x; }' });
  assert.notEqual(r.exitCode, 0);
  assert.equal(r.timedOut, false);
  assert.match(r.stderr, /error/);
  assert.match(r.stderr, /compile failed/);
});

test('compile errors are reported (Java source launch)', async (t) => {
  if (!has('java')) { t.skip('java not installed'); return; }
  const r = await run({ language: 'java', code: 'public class Broken { public static void main(String[] a) { int x = "s"; } }' });
  assert.notEqual(r.exitCode, 0);
  assert.match(r.stderr, /error/);
});

test('unknown language is a tool error', async () => {
  const res = await call('run_code', { language: 'cobol', code: 'DISPLAY "HI".' });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /Unknown language "cobol"/);
});

test('unavailable language is a tool error with the reason', async (t) => {
  const missing = languages.find((l) => !l.available);
  if (!missing) { t.skip('every language is installed'); return; }
  const res = await call('run_code', { language: missing.id, code: 'x' });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /not available/);
});

test('code over 100 KB is a tool error', async () => {
  const res = await call('run_code', { language: 'python', code: '#'.repeat(100 * 1024 + 1) });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /too large/);
});

test('runs are queued one at a time', async () => {
  const code = 'const t = Date.now(); while (Date.now() - t < 400) {} console.log(Date.now())';
  const started = Date.now();
  const rs = await Promise.all([run({ language: 'js', code }), run({ language: 'js', code }), run({ language: 'js', code })]);
  const ends = rs.map((r) => Number(r.stdout)).sort();
  assert.ok(ends[2] - ends[0] >= 700, 'runs should not overlap');
  assert.ok(Date.now() - started >= 1200);
});

test('runs in a fresh temp folder that is deleted afterwards, with a minimal env', async () => {
  const r = await run({ language: 'python', code: 'import os, json\nprint(json.dumps({"cwd": os.getcwd(), "files": os.listdir("."), "env": sorted(os.environ)}))' });
  const info = JSON.parse(r.stdout);
  assert.match(path.basename(info.cwd), /^learn-runner-/);
  assert.deepEqual(info.files, ['main.py']);
  assert.ok(!info.env.includes('npm_config_cache') && !info.env.includes('NODE_OPTIONS'));
  const leftovers = readdirSync(tmp).filter((f) => f.startsWith('learn-runner-'));
  assert.deepEqual(leftovers, []);
});
