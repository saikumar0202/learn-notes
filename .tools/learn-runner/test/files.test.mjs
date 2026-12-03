// learnfiles mode: end-to-end through the SDK client, plus unit tests.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync, readdirSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parseRelPath, FilesError, createFileOps, stampFor, isInside } from '../lib/files.mjs';

const SERVER = fileURLToPath(new URL('../server.mjs', import.meta.url));
const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lf-test-')));
const root = path.join(base, 'Learn');
const outside = path.join(base, 'outside');
const R = (...p) => path.join(root, ...p);
const put = (rel, content = rel) => { mkdirSync(path.dirname(R(rel)), { recursive: true }); writeFileSync(R(rel), content); };

let client;
const call = (name, args = {}) => client.callTool({ name, arguments: args });
async function ok(name, args) {
  const res = await call(name, args);
  assert.ok(!res.isError, `unexpected error: ${res.content[0].text}`);
  return JSON.parse(res.content[0].text);
}
async function refused(name, args, re) {
  const res = await call(name, args);
  assert.equal(res.isError, true, `expected an error for ${JSON.stringify(args)}, got ${res.content[0].text}`);
  assert.match(res.content[0].text, re);
}

before(async () => {
  mkdirSync(outside, { recursive: true });
  writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  put('notes/a.md'); put('notes/sub/b.md'); put('notes/keep.md'); put('.git/config'); put('.tools/tool.txt');
  symlinkSync(outside, R('escape'), 'dir');
  symlinkSync(path.join(outside, 'secret.txt'), R('escape-file.txt'), 'file');
  client = new Client({ name: 'learnfiles-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER, '--mode', 'files', '--root', root], stderr: 'ignore' }));
});

after(async () => {
  await client?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('learnfiles over MCP', () => {
  test('exposes only the four file tools with the right annotations', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['list_trash', 'move_path', 'restore_path', 'trash_path']);
    const a = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    assert.equal(a.list_trash.readOnlyHint, true);
    for (const n of ['move_path', 'trash_path', 'restore_path']) {
      assert.equal(a[n].readOnlyHint, false); assert.equal(a[n].destructiveHint, false);
    }
    assert.equal(client.getServerVersion().name, 'learnfiles');
  });

  test('move_path renames and creates parent folders', async () => {
    const r = await ok('move_path', { from: 'notes/a.md', to: 'notes/new/deep/a2.md' });
    assert.deepEqual(r, { from: 'notes/a.md', to: 'notes/new/deep/a2.md' });
    assert.equal(readFileSync(R('notes/new/deep/a2.md'), 'utf8'), 'notes/a.md');
    assert.ok(!existsSync(R('notes/a.md')));
  });

  test('move_path moves folders and normalizes ./ and trailing slashes', async () => {
    const r = await ok('move_path', { from: './notes/sub/', to: 'notes//moved-sub' });
    assert.deepEqual(r, { from: 'notes/sub', to: 'notes/moved-sub' });
    assert.ok(existsSync(R('notes/moved-sub/b.md')));
  });

  test('move_path refusals', async () => {
    put('notes/x.md'); put('notes/y.md');
    await refused('move_path', { from: 'notes/x.md', to: 'notes/y.md' }, /already exists/);
    assert.equal(readFileSync(R('notes/y.md'), 'utf8'), 'notes/y.md');
    await refused('move_path', { from: 'notes/missing.md', to: 'notes/z.md' }, /does not exist/);
    await refused('move_path', { from: 'notes', to: 'notes/inner/notes' }, /into itself/);
    await refused('move_path', { from: '/etc/passwd', to: 'p' }, /absolute/);
    await refused('move_path', { from: 'C:\\Windows\\win.ini', to: 'p' }, /drive letters/);
    await refused('move_path', { from: 'notes/x.md', to: 'D:/Other/x.md' }, /drive letters/);
    await refused('move_path', { from: '\\\\server\\share\\x', to: 'p' }, /absolute/);
    await refused('move_path', { from: 'notes\\x.md', to: 'p' }, /"\/" separators/);
    await refused('move_path', { from: '../outside/secret.txt', to: 'p' }, /\.\./);
    await refused('move_path', { from: 'notes/x.md', to: 'notes/../../x.md' }, /\.\./);
    await refused('move_path', { from: '.git/config', to: 'config' }, /\.git/);
    await refused('move_path', { from: 'notes/x.md', to: '.git/x.md' }, /\.git/);
    await refused('move_path', { from: 'notes/x.md', to: 'sub/.GIT/x.md' }, /\.git/);
    await refused('move_path', { from: '.tools/tool.txt', to: 't.txt' }, /\.tools/);
    await refused('move_path', { from: 'notes/x.md', to: '.tools/x.md' }, /\.tools/);
    await refused('move_path', { from: '.trash', to: 'trash-copy' }, /\.trash/);
    await refused('move_path', { from: 'notes/x.md', to: '.trash/x.md' }, /\.trash/);
    await refused('move_path', { from: 'escape/secret.txt', to: 'stolen.txt' }, /outside the Learn folder/);
    await refused('move_path', { from: 'escape-file.txt', to: 'stolen.txt' }, /outside the Learn folder/);
    await refused('move_path', { from: 'notes/x.md', to: 'escape/planted.md' }, /outside the Learn folder/);
    await refused('move_path', { from: 'notes/x.md', to: 'escape/new/dir/planted.md' }, /outside the Learn folder/);
    await refused('move_path', { from: '.', to: 'x' }, /not the folder itself/);
    await refused('move_path', { from: '', to: 'x' }, /non-empty/);
    await refused('move_path', { from: 'notes/x.md' }, /"to" must be a non-empty/);
    assert.ok(!existsSync(path.join(outside, 'planted.md')) && !existsSync(path.join(outside, 'new')));
    assert.ok(existsSync(path.join(outside, 'secret.txt')));
  });

  let trashedFile;
  test('trash_path moves a file into .trash/<stamp>/<path>', async () => {
    put('notes/t1.md', 'T1');
    const r = await ok('trash_path', { path: 'notes/t1.md' });
    assert.equal(r.path, 'notes/t1.md');
    assert.match(r.trashPath, /^\.trash\/\d{8}-\d{6}(-\d+)?\/notes\/t1\.md$/);
    assert.equal(readFileSync(R(...r.trashPath.split('/')), 'utf8'), 'T1');
    assert.ok(!existsSync(R('notes/t1.md')));
    trashedFile = r.trashPath;
  });

  let trashedDir;
  test('trash_path moves a folder', async () => {
    put('notes/folder/one.md'); put('notes/folder/two.md', '12345');
    const r = await ok('trash_path', { path: 'notes/folder' });
    assert.ok(existsSync(R(...r.trashPath.split('/'), 'two.md')));
    trashedDir = r.trashPath;
  });

  test('trash_path refusals', async () => {
    await refused('trash_path', { path: 'notes/nope.md' }, /does not exist/);
    await refused('trash_path', { path: '.git' }, /\.git/);
    await refused('trash_path', { path: '.tools/tool.txt' }, /\.tools/);
    await refused('trash_path', { path: trashedFile }, /\.trash/);
    await refused('trash_path', { path: 'escape/secret.txt' }, /outside/);
    await refused('trash_path', { path: 'C:/Learn/notes' }, /drive letters/);
    await refused('trash_path', { path: '/notes/keep.md' }, /absolute/);
    await refused('trash_path', { path: 'notes/../..' }, /\.\./);
    await refused('trash_path', {}, /non-empty/);
  });

  test('list_trash lists trashed items with size and type', async () => {
    const { items } = await ok('list_trash', {});
    const f = items.find((i) => i.trashPath === trashedFile);
    assert.deepEqual({ ...f, trashedAt: typeof f.trashedAt }, { trashPath: trashedFile, path: 'notes/t1.md', trashedAt: 'string', size: 2, isDir: false });
    assert.ok(!Number.isNaN(Date.parse(f.trashedAt)));
    const d = items.find((i) => i.trashPath === trashedDir);
    assert.equal(d.isDir, true); assert.equal(d.path, 'notes/folder');
    assert.equal(d.size, 'notes/folder/one.md'.length + 5);
  });

  test('restore_path refusals', async () => {
    put('notes/t1.md', 'new one');
    await refused('restore_path', { trashPath: trashedFile }, /already exists/);
    await refused('restore_path', { trashPath: 'notes/keep.md' }, /must look like/);
    await refused('restore_path', { trashPath: '.trash/not-a-stamp/x' }, /must look like/);
    await refused('restore_path', { trashPath: '.trash/20260101-000000/x.md' }, /does not exist/);
    await refused('restore_path', { trashPath: `${trashedDir}/one.md` }, /not a trashed item/);
    await refused('restore_path', { trashPath: '.trash/../notes/keep.md' }, /\.\./);
    await refused('restore_path', { trashPath: trashedFile, to: '.git/t1.md' }, /\.git/);
    await refused('restore_path', { trashPath: trashedFile, to: '.trash/t1.md' }, /\.trash/);
    await refused('restore_path', { trashPath: trashedFile, to: 'escape/t1.md' }, /outside/);
    await refused('restore_path', { trashPath: trashedFile, to: 'C:\\Learn\\t1.md' }, /drive letters/);
    await refused('restore_path', {}, /non-empty/);
  });

  test('restore_path to another location, then the default original path', async () => {
    const r1 = await ok('restore_path', { trashPath: trashedFile, to: 'notes/restored/t1.md' });
    assert.deepEqual(r1, { trashPath: trashedFile, to: 'notes/restored/t1.md' });
    assert.equal(readFileSync(R('notes/restored/t1.md'), 'utf8'), 'T1');
    assert.ok(!existsSync(R(...trashedFile.split('/'))));
    // the file's stamp folder is gone unless the folder item (same second) still lives in it
    const fileStamp = trashedFile.split('/')[1];
    if (fileStamp !== trashedDir.split('/')[1]) assert.ok(!existsSync(R('.trash', fileStamp)));

    const r2 = await ok('restore_path', { trashPath: trashedDir });
    assert.equal(r2.to, 'notes/folder');
    assert.ok(existsSync(R('notes/folder/two.md')));
    assert.deepEqual((await ok('list_trash', {})).items, []);
    assert.ok(!existsSync(R('.trash')) || readdirSync(R('.trash')).length === 0);
  });

  test('unknown tool name is an error', async () => {
    await refused('run_code', { language: 'js', code: '1' }, /Unknown tool/);
  });
});

describe('learnfiles startup', () => {
  test('refuses to start without --root', () => {
    const r = spawnSync(process.execPath, [SERVER, '--mode', 'files'], { input: '', encoding: 'utf8', timeout: 10000 });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /needs --root/);
  });
  test('refuses a missing root folder', () => {
    const r = spawnSync(process.execPath, [SERVER, '--mode', 'files', '--root', path.join(base, 'nope')], { input: '', encoding: 'utf8', timeout: 10000 });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /does not exist/);
  });
  test('refuses an unknown mode', () => {
    const r = spawnSync(process.execPath, [SERVER, '--mode', 'banana'], { input: '', encoding: 'utf8', timeout: 10000 });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /unknown --mode/);
  });
});

describe('learnfiles unit', () => {
  const bad = (p, re, opts) => assert.throws(() => parseRelPath(p, opts), (e) => e instanceof FilesError && re.test(e.message), p);

  test('Windows-style and absolute paths are rejected', () => {
    bad('C:\\Users\\sai\\file.txt', /drive letters/);
    bad('c:relative.txt', /drive letters/);
    bad('D:/Learn/notes', /drive letters/);
    bad('\\\\server\\share\\x', /absolute/);
    bad('\\\\?\\C:\\x', /absolute/);
    bad('\\notes\\a.md', /absolute/);
    bad('notes\\a.md', /separators/);
    bad('notes\\..\\..\\x', /separators/);
    bad('/etc/passwd', /absolute/);
    bad('//server/share', /absolute/);
  });

  test('dot-dot, reserved folders and bad characters', () => {
    bad('..', /\.\./); bad('a/../../b', /\.\./); bad('a/..', /\.\./);
    bad('.git', /\.git/); bad('x/.Git/HEAD', /\.git/); bad('.TOOLS/a', /\.tools/i);
    bad('.trash/20261203-101500/a', /\.trash/);
    assert.deepEqual(parseRelPath('.trash/20261203-101500/a', { allowTrash: true }), ['.trash', '20261203-101500', 'a']);
    bad('notes/a:b.md', /not allowed/); bad('notes/a?.md', /not allowed/); bad('a\0b', /NUL/);
    bad('.', /not the folder itself/); bad('./', /not the folder itself/); bad('', /non-empty/); bad(42, /non-empty/);
  });

  test('normal paths are normalized', () => {
    assert.deepEqual(parseRelPath('./notes//java/./a.md'), ['notes', 'java', 'a.md']);
    assert.deepEqual(parseRelPath('notes/java/'), ['notes', 'java']);
    assert.deepEqual(parseRelPath('notes/.trash/a'), ['notes', '.trash', 'a']); // only top-level .trash is special
  });

  test('isInside with Windows paths', () => {
    assert.equal(isInside('D:\\Learn', 'D:\\Learn\\notes\\a.md', path.win32), true);
    assert.equal(isInside('D:\\Learn', 'd:\\learn\\notes', path.win32), true);
    assert.equal(isInside('D:\\Learn', 'D:\\Learning\\x', path.win32), false);
    assert.equal(isInside('D:\\Learn', 'E:\\Learn\\x', path.win32), false);
    assert.equal(isInside('D:\\Learn', 'D:\\', path.win32), false);
  });

  test('stamp format', () => {
    assert.equal(stampFor(new Date(2026, 11, 3, 9, 5, 7)), '20261203-090507');
  });

  test('same-second trash gets -2, -3 suffixes', async () => {
    const r = mkdtempSync(path.join(os.tmpdir(), 'lf-unit-'));
    try {
      const fixed = new Date(2026, 11, 3, 10, 15, 0);
      const ops = createFileOps({ root: r, now: () => fixed });
      const paths = [];
      for (let i = 0; i < 3; i++) {
        writeFileSync(path.join(r, 'a.md'), String(i));
        paths.push((await ops.call('trash_path', { path: 'a.md' })).trashPath);
      }
      assert.deepEqual(paths, ['.trash/20261203-101500/a.md', '.trash/20261203-101500-2/a.md', '.trash/20261203-101500-3/a.md']);
      const { items } = await ops.call('list_trash');
      assert.equal(items.length, 3);
      assert.equal(items[0].trashedAt, fixed.toISOString());
      // a different path in the same second shares the folder
      writeFileSync(path.join(r, 'b.md'), 'b');
      assert.equal((await ops.call('trash_path', { path: 'b.md' })).trashPath, '.trash/20261203-101500/b.md');
      await ops.call('restore_path', { trashPath: '.trash/20261203-101500/a.md' });
      assert.ok(existsSync(path.join(r, '.trash/20261203-101500/b.md')), 'other item in the stamp folder stays');
    } finally { rmSync(r, { recursive: true, force: true }); }
  });

  test('cross-device rename falls back to copy + remove', async () => {
    const r = mkdtempSync(path.join(os.tmpdir(), 'lf-unit-'));
    try {
      let calls = 0;
      const exdev = async () => { calls++; const e = new Error('cross-device link not permitted'); e.code = 'EXDEV'; throw e; };
      const ops = createFileOps({ root: r, rename: exdev });
      mkdirSync(path.join(r, 'dir/inner'), { recursive: true });
      writeFileSync(path.join(r, 'dir/inner/f.txt'), 'data');
      await ops.call('move_path', { from: 'dir', to: 'other/dir2' });
      assert.equal(calls, 1);
      assert.equal(readFileSync(path.join(r, 'other/dir2/inner/f.txt'), 'utf8'), 'data');
      assert.ok(!existsSync(path.join(r, 'dir')));
    } finally { rmSync(r, { recursive: true, force: true }); }
  });
});
