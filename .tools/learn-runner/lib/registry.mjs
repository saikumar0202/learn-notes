// Language registry: loads languages.json (+ optional user override file),
// validates entries, resolves per-OS variants and detects availability.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execCommand } from './exec.mjs';
import { buildEnv } from './env.mjs';
import os from 'node:os';

export const DEFAULT_REGISTRY_PATH = fileURLToPath(new URL('../languages.json', import.meta.url));
const DETECT_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 60_000;
const ID_RE = /^[a-z0-9][a-z0-9_+#.-]{0,39}$/;
const FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;

function isArgv(v) {
  return Array.isArray(v) && v.length > 0 && v.every((a) => typeof a === 'string');
}

function readJson(file) {
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  const list = Array.isArray(parsed) ? parsed : parsed?.languages;
  if (!Array.isArray(list)) throw new Error(`${file}: expected {"languages": [...]} or an array`);
  return list;
}

/** Validate one raw entry; returns an error string or null. */
export function validateEntry(e) {
  if (!e || typeof e !== 'object') return 'entry is not an object';
  if (typeof e.id !== 'string' || !ID_RE.test(e.id)) return `invalid id ${JSON.stringify(e.id)}`;
  if (e.disabled === true) return null;
  if (typeof e.label !== 'string' || !e.label) return `${e.id}: label is required`;
  if (e.fence !== undefined && !(Array.isArray(e.fence) && e.fence.every((f) => typeof f === 'string'))) {
    return `${e.id}: fence must be an array of strings`;
  }
  if (typeof e.file !== 'string' || !FILE_RE.test(e.file)) return `${e.id}: file must be a plain file name like main.py`;
  if (e.fileFromCode !== undefined) {
    const f = e.fileFromCode;
    if (!f || typeof f.pattern !== 'string' || typeof f.file !== 'string') return `${e.id}: fileFromCode needs pattern and file`;
    try { new RegExp(f.pattern); } catch (err) { return `${e.id}: bad fileFromCode.pattern: ${err.message}`; }
  }
  const variants = e.variants ?? [{}];
  if (!Array.isArray(variants) || variants.length === 0) return `${e.id}: variants must be a non-empty array`;
  for (const [i, v] of variants.entries()) {
    const m = { ...e, ...v };
    const where = e.variants ? `${e.id} variant ${i}` : e.id;
    if (!isArgv(m.detect)) return `${where}: detect must be a non-empty array of strings`;
    if (!isArgv(m.run)) return `${where}: run must be a non-empty array of strings`;
    if (m.compile !== undefined && !isArgv(m.compile)) return `${where}: compile must be a non-empty array of strings`;
    if (m.os !== undefined && !(Array.isArray(m.os) && m.os.every((o) => typeof o === 'string'))) return `${where}: os must be an array like ["win32"]`;
  }
  for (const k of ['env']) {
    if (e[k] !== undefined && (typeof e[k] !== 'object' || Array.isArray(e[k]) || !Object.values(e[k]).every((x) => typeof x === 'string'))) {
      return `${e.id}: env must be an object of strings`;
    }
  }
  if (e.passEnv !== undefined && !(Array.isArray(e.passEnv) && e.passEnv.every((x) => typeof x === 'string'))) return `${e.id}: passEnv must be an array of strings`;
  if (e.minVersion !== undefined && parseVersion(e.minVersion) === null) return `${e.id}: minVersion must look like 1.2.3`;
  return null;
}

/**
 * Load the registry. Override entries replace built-in ones with the same id
 * (or add new ones); {"id": "x", "disabled": true} removes one.
 */
export function loadRegistry({ basePath = DEFAULT_REGISTRY_PATH, overridePath = process.env.LEARN_RUNNER_LANGUAGES, log = () => {} } = {}) {
  const byId = new Map();
  const sources = [[basePath, readJson(basePath)]];
  if (overridePath) {
    try {
      sources.push([overridePath, readJson(overridePath)]);
    } catch (err) {
      log(`learn-runner: could not read LEARN_RUNNER_LANGUAGES (${overridePath}): ${err.message}`);
    }
  }
  for (const [src, list] of sources) {
    for (const raw of list) {
      const problem = validateEntry(raw);
      if (problem) { log(`learn-runner: skipping entry in ${src}: ${problem}`); continue; }
      if (raw.disabled === true) { byId.delete(raw.id); continue; }
      byId.delete(raw.id); // keep override order sensible
      byId.set(raw.id, raw);
    }
  }
  return [...byId.values()];
}

export function parseVersion(text) {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

export function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/** Variants of an entry that apply to this OS, merged with entry-level defaults. */
export function variantsFor(entry, platform = process.platform) {
  const { variants, ...base } = entry;
  return (variants ?? [{}]).map((v) => ({ ...base, ...v })).filter((v) => !v.os || v.os.includes(platform));
}

/** Replace {file} {dir} {exe} {node} placeholders in an argv array. */
export function expandArgs(argv, vars) {
  return argv.map((a) => a.replace(/\{(file|dir|exe|node)\}/g, (_, k) => vars[k] ?? `{${k}}`));
}

/** Path of the compiled program: <dir>/main (POSIX) or <dir>\main.exe (Windows). */
export function exePath(dir, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  return p.join(dir, platform === 'win32' ? 'main.exe' : 'main');
}

/** Pick the source file name, e.g. Java "public class Hello" -> Hello.java. */
export function fileNameFor(entry, code) {
  const f = entry.fileFromCode;
  if (f) {
    const m = new RegExp(f.pattern, 'm').exec(code);
    if (m) {
      const name = f.file.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? '');
      if (FILE_RE.test(name)) return name;
    }
  }
  return entry.file;
}

async function detectVariant(v, { platform }) {
  const argv = expandArgs(v.detect, { node: process.execPath, dir: os.tmpdir(), file: '', exe: '' });
  const env = buildEnv(v, process.env, platform);
  const r = await execCommand(argv, { cwd: os.tmpdir(), env, timeoutMs: DETECT_TIMEOUT_MS, maxBytes: 8192 });
  if (r.spawnError) {
    return { ok: false, reason: r.spawnError.code === 'ENOENT' ? `${argv[0]} not found on PATH` : `${argv[0]}: ${r.spawnError.message}` };
  }
  if (r.timedOut) return { ok: false, reason: `${argv.join(' ')} timed out` };
  if (r.exitCode !== 0) return { ok: false, reason: `${argv.join(' ')} exited with code ${r.exitCode}` };
  const text = `${r.stdout}\n${r.stderr}`;
  const parsed = parseVersion(text);
  const version = (/(\d+\.\d+(?:\.\d+)?)/.exec(text) || [])[1] ?? null;
  if (v.minVersion) {
    const min = parseVersion(v.minVersion);
    if (!parsed || compareVersions(parsed, min) < 0) {
      return { ok: false, version, reason: `${v.minVersionReason ?? `version ${v.minVersion} or newer is needed`} (found ${version ?? 'unknown version'})` };
    }
  }
  return { ok: true, version };
}

export class Registry {
  constructor({ entries, platform = process.platform, ttlMs = CACHE_TTL_MS, now = () => Date.now() }) {
    this.entries = entries;
    this.platform = platform;
    this.ttlMs = ttlMs;
    this.now = now;
    this.cache = null; // { at, promise }
  }

  /** Find an entry by id or fence alias (case-insensitive). */
  find(name) {
    const n = String(name ?? '').trim().toLowerCase();
    return this.entries.find((e) => e.id === n) ?? this.entries.find((e) => (e.fence ?? []).some((f) => f.toLowerCase() === n));
  }

  detectAll() {
    if (this.cache && this.now() - this.cache.at < this.ttlMs) return this.cache.promise;
    const promise = Promise.all(this.entries.map((e) => this.#detectEntry(e)));
    this.cache = { at: this.now(), promise };
    return promise;
  }

  async #detectEntry(entry) {
    const variants = variantsFor(entry, this.platform);
    const out = { entry, variant: null, available: false, version: null, reason: null };
    if (variants.length === 0) { out.reason = `not supported on ${this.platform}`; return out; }
    let firstFailure = null;
    for (const v of variants) {
      let res;
      try { res = await detectVariant(v, { platform: this.platform }); } catch (err) { res = { ok: false, reason: err.message }; }
      if (res.ok) return { ...out, variant: v, available: true, version: res.version ?? null };
      firstFailure ??= res;
      // a found-but-too-old tool is the most useful reason to report
      if (res.version) firstFailure = res;
    }
    return { ...out, version: firstFailure?.version ?? null, reason: firstFailure?.reason ?? 'not available' };
  }

  async listLanguages() {
    const all = await this.detectAll();
    return all.map((d) => ({
      id: d.entry.id,
      label: d.entry.label,
      fence: d.entry.fence ?? [d.entry.id],
      available: d.available,
      version: d.version,
      reason: d.available ? null : d.reason,
    }));
  }

  /** Detection result for one entry (uses the 60 s cache). */
  async resolve(entry) {
    const all = await this.detectAll();
    return all.find((d) => d.entry === entry);
  }
}
