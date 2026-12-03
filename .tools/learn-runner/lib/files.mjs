// "learnfiles" mode: safe move / trash / restore inside one root folder.
// All caller paths are relative to the root and use "/" separators.
import fs from 'node:fs/promises';
import path from 'node:path';

export class FilesError extends Error {}

export const TRASH_DIR = '.trash';
const MANIFEST = '.learnfiles.json';
const BLOCKED_TOP = new Set(['.tools']);
const STAMP_RE = /^\d{8}-\d{6}(?:-\d+)?$/;

/**
 * Validate and normalize a relative path. Pure string check (no disk access),
 * so it behaves the same on every OS.
 * @returns {string[]} normalized segments
 */
export function parseRelPath(input, { label = 'path', allowTrash = false } = {}) {
  if (typeof input !== 'string' || input.trim() === '') throw new FilesError(`"${label}" must be a non-empty relative path like "notes/java/intro.md".`);
  const p = input;
  if (p.includes('\0')) throw new FilesError(`"${label}" contains a NUL character.`);
  if (/^[A-Za-z]:/.test(p)) throw new FilesError(`"${label}" must be relative to the Learn folder; drive letters like "${p.slice(0, 2)}" are not allowed.`);
  if (p.startsWith('/') || p.startsWith('\\')) throw new FilesError(`"${label}" must be relative to the Learn folder, not an absolute path.`);
  if (p.includes('\\')) throw new FilesError(`"${label}" must use "/" separators, not "\\".`);
  if (p.split('/').includes('..')) throw new FilesError(`"${label}" must not contain ".." segments.`);
  const norm = path.posix.normalize(p).replace(/\/+$/, '');
  if (norm === '.' || norm === '') throw new FilesError(`"${label}" must name a file or folder inside the Learn folder, not the folder itself.`);
  const segs = norm.split('/');
  if (segs.includes('..')) throw new FilesError(`"${label}" must not contain ".." segments.`);
  for (const s of segs) {
    if (/[<>:"|?*\x00-\x1f]/.test(s)) throw new FilesError(`"${label}" contains a character that is not allowed in file names: ${JSON.stringify(s)}.`);
  }
  const lower = segs.map((s) => s.toLowerCase());
  if (lower.includes('.git')) throw new FilesError(`"${label}" is inside .git, which learnfiles never touches.`);
  if (BLOCKED_TOP.has(lower[0])) throw new FilesError(`"${label}" is inside ${segs[0]}, which learnfiles never touches.`);
  if (lower[0] === TRASH_DIR && !allowTrash) throw new FilesError(`"${label}" is inside .trash; use restore_path or list_trash for trashed items.`);
  return segs;
}

/** Is `child` (absolute) equal to or inside `parent` (absolute)? */
export function isInside(parent, child, pathMod = path) {
  const rel = pathMod.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !pathMod.isAbsolute(rel));
}

/** Local-time stamp YYYYMMDD-HHMMSS. */
export function stampFor(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

async function exists(abs) {
  try { await fs.lstat(abs); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

async function sizeOf(abs) {
  const st = await fs.lstat(abs);
  if (!st.isDirectory()) return st.isSymbolicLink() ? 0 : st.size;
  let total = 0;
  for (const name of await fs.readdir(abs)) total += await sizeOf(path.join(abs, name));
  return total;
}

export function createFileOps({ root, now = () => new Date(), rename = fs.rename }) {
  let rootReal;
  const ready = fs.realpath(root).then(async (r) => {
    const st = await fs.stat(r);
    if (!st.isDirectory()) throw new Error(`--root is not a folder: ${root}`);
    rootReal = r;
  });

  // one operation at a time
  let tail = Promise.resolve();
  const serial = (fn) => { const r = tail.then(fn, fn); tail = r.catch(() => {}); return r; };

  const toAbs = (segs) => path.join(rootReal, ...segs);
  const rel = (abs) => path.relative(rootReal, abs).split(path.sep).join('/');

  /** Real path of the deepest existing ancestor (or the path itself) must stay in root. */
  async function checkReal(abs, label, { mustExist }) {
    let probe = abs;
    for (;;) {
      try {
        const real = await fs.realpath(probe);
        if (!isInside(rootReal, real)) throw new FilesError(`"${label}" resolves outside the Learn folder (through a link), so it was refused.`);
        return;
      } catch (e) {
        if (e instanceof FilesError) throw e;
        if (e.code !== 'ENOENT') throw e;
        if (mustExist && probe === abs) {
          // a dangling link still exists as an entry; a missing path does not
          if (await exists(abs)) throw new FilesError(`"${label}" is a broken link; refused.`);
          throw new FilesError(`"${label}" does not exist: ${rel(abs)}`);
        }
        const up = path.dirname(probe);
        if (up === probe) return;
        probe = up;
      }
    }
  }

  async function source(p, label, opts) {
    const segs = parseRelPath(p, { label, ...opts });
    const abs = toAbs(segs);
    if (!isInside(rootReal, abs) || abs === rootReal) throw new FilesError(`"${label}" is outside the Learn folder.`);
    await checkReal(abs, label, { mustExist: true });
    return { segs, abs };
  }

  async function target(p, label) {
    const segs = parseRelPath(p, { label });
    const abs = toAbs(segs);
    if (!isInside(rootReal, abs) || abs === rootReal) throw new FilesError(`"${label}" is outside the Learn folder.`);
    if (await exists(abs)) throw new FilesError(`"${label}" already exists: ${segs.join('/')}. Nothing was changed.`);
    await checkReal(abs, label, { mustExist: false });
    return { segs, abs };
  }

  async function makeParent(abs, label) {
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await checkReal(path.dirname(abs), label, { mustExist: true });
  }

  /** rename, falling back to copy + remove across devices. */
  async function movePath(fromAbs, toAbsPath) {
    try {
      await rename(fromAbs, toAbsPath);
    } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      await fs.cp(fromAbs, toAbsPath, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true, preserveTimestamps: true });
      await fs.rm(fromAbs, { recursive: true, force: true });
    }
  }

  async function readManifest(stampDir) {
    try {
      const data = JSON.parse(await fs.readFile(path.join(stampDir, MANIFEST), 'utf8'));
      return Array.isArray(data?.items) ? data.items : [];
    } catch { return null; }
  }
  const writeManifest = (stampDir, items) => fs.writeFile(path.join(stampDir, MANIFEST), JSON.stringify({ items }, null, 2));

  /** Remove empty folders from `dir` up to (and including) `stopAt`. */
  async function pruneEmpty(dir, stopAt) {
    let d = dir;
    while (isInside(stopAt, d)) {
      try { await fs.rmdir(d); } catch { return; }
      if (d === stopAt) return;
      d = path.dirname(d);
    }
  }

  const ops = {
    async move_path({ from, to } = {}) {
      const src = await source(from, 'from');
      const dst = await target(to, 'to');
      if (isInside(src.abs, dst.abs)) throw new FilesError('"to" is inside "from"; a folder cannot be moved into itself.');
      await makeParent(dst.abs, 'to');
      await movePath(src.abs, dst.abs);
      return { from: src.segs.join('/'), to: dst.segs.join('/') };
    },

    async trash_path({ path: p } = {}) {
      const src = await source(p, 'path');
      const relPath = src.segs.join('/');
      const base = stampFor(now());
      let stamp = base;
      for (let n = 2; await exists(path.join(rootReal, TRASH_DIR, stamp, ...src.segs)); n++) stamp = `${base}-${n}`;
      const stampDir = path.join(rootReal, TRASH_DIR, stamp);
      const dest = path.join(stampDir, ...src.segs);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await checkReal(path.dirname(dest), 'path', { mustExist: true });
      const isDir = (await fs.lstat(src.abs)).isDirectory();
      await movePath(src.abs, dest);
      const items = (await readManifest(stampDir)) ?? [];
      items.push({ path: relPath, trashedAt: now().toISOString(), isDir });
      await writeManifest(stampDir, items);
      return { path: relPath, trashPath: `${TRASH_DIR}/${stamp}/${relPath}` };
    },

    async restore_path({ trashPath, to } = {}) {
      const segs = parseRelPath(trashPath, { label: 'trashPath', allowTrash: true });
      if (segs[0] !== TRASH_DIR || segs.length < 3 || !STAMP_RE.test(segs[1])) {
        throw new FilesError('"trashPath" must look like ".trash/<YYYYMMDD-HHMMSS>/<original path>", as returned by trash_path or list_trash.');
      }
      if (segs[2] === MANIFEST) throw new FilesError('"trashPath" is not a trashed item.');
      const src = await source(trashPath, 'trashPath', { allowTrash: true });
      const original = segs.slice(2).join('/');
      const stampDir = path.join(rootReal, TRASH_DIR, segs[1]);
      const items = await readManifest(stampDir);
      if (items && !items.some((i) => i.path === original)) {
        throw new FilesError(`"trashPath" is not a trashed item (see list_trash): ${segs.join('/')}`);
      }
      const dst = await target(to ?? original, 'to');
      await makeParent(dst.abs, 'to');
      await movePath(src.abs, dst.abs);
      if (items) {
        const left = items.filter((i) => i.path !== original);
        if (left.length) await writeManifest(stampDir, left); else await fs.rm(path.join(stampDir, MANIFEST), { force: true });
      }
      await pruneEmpty(path.dirname(src.abs), stampDir);
      await pruneEmpty(path.join(rootReal, TRASH_DIR), path.join(rootReal, TRASH_DIR));
      return { trashPath: segs.join('/'), to: dst.segs.join('/') };
    },

    async list_trash() {
      const trashAbs = path.join(rootReal, TRASH_DIR);
      let stamps = [];
      try { stamps = (await fs.readdir(trashAbs, { withFileTypes: true })).filter((d) => d.isDirectory() && STAMP_RE.test(d.name)).map((d) => d.name); } catch {}
      const items = [];
      for (const stamp of stamps.sort()) {
        const stampDir = path.join(trashAbs, stamp);
        let entries = await readManifest(stampDir);
        if (!entries) {
          // no manifest (made by hand?): treat top-level entries as items
          const st = await fs.stat(stampDir);
          entries = (await fs.readdir(stampDir)).filter((n) => n !== MANIFEST).map((n) => ({ path: n, trashedAt: st.mtime.toISOString() }));
        }
        for (const e of entries) {
          const abs = path.join(stampDir, ...String(e.path).split('/'));
          let st;
          try { st = await fs.lstat(abs); } catch { continue; }
          items.push({
            trashPath: `${TRASH_DIR}/${stamp}/${e.path}`,
            path: e.path,
            trashedAt: e.trashedAt,
            size: await sizeOf(abs),
            isDir: st.isDirectory(),
          });
        }
      }
      return { items };
    },
  };

  return {
    ready,
    async call(name, args) {
      await ready;
      if (!Object.hasOwn(ops, name)) throw new FilesError(`Unknown tool "${name}".`);
      return serial(() => ops[name](args ?? {}));
    },
  };
}

export const FILE_TOOLS = [
  {
    name: 'move_path',
    title: 'Move or rename',
    description: 'Move or rename a file or folder inside the Learn folder. Paths are relative with "/" separators. Refuses if "to" already exists; creates missing parent folders.',
    inputSchema: {
      type: 'object',
      properties: { from: { type: 'string', description: 'Existing path, e.g. "notes/java/old.md".' }, to: { type: 'string', description: 'New path, e.g. "notes/java/basics/intro.md".' } },
      required: ['from', 'to'],
      additionalProperties: false,
    },
    annotations: { title: 'Move or rename', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'trash_path',
    title: 'Move to trash',
    description: 'Move a file or folder into .trash/<YYYYMMDD-HHMMSS>/<path> inside the Learn folder (recoverable with restore_path).',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Path to trash, e.g. "notes/scratch.md".' } },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { title: 'Move to trash', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'restore_path',
    title: 'Restore from trash',
    description: 'Move a trashed item back, to its original path by default. Refuses if the target exists.',
    inputSchema: {
      type: 'object',
      properties: {
        trashPath: { type: 'string', description: 'As returned by trash_path or list_trash, e.g. ".trash/20261203-101500/notes/scratch.md".' },
        to: { type: 'string', description: 'Optional new location; defaults to the original path.' },
      },
      required: ['trashPath'],
      additionalProperties: false,
    },
    annotations: { title: 'Restore from trash', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'list_trash',
    title: 'List trash',
    description: 'List the items in the Learn folder\'s .trash.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List trash', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];
