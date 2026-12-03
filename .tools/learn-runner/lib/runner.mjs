// run_code: validate, write the source into a fresh temp folder, compile
// (optional) and run within one shared time budget, then clean up.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execCommand, DEFAULT_MAX_BYTES } from './exec.mjs';
import { buildEnv } from './env.mjs';
import { expandArgs, exePath, fileNameFor } from './registry.mjs';

export const MAX_CODE_BYTES = 100 * 1024;
export const MAX_STDIN_BYTES = 100 * 1024;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_TIMEOUT_MS = 30_000;

/** An error that should reach the caller as an MCP tool error (isError: true). */
export class RunnerError extends Error {}

export function normalizeArgs(args) {
  const a = args ?? {};
  if (typeof a.language !== 'string' || !a.language.trim()) throw new RunnerError('"language" must be a non-empty string, e.g. "python". Call list_languages to see the options.');
  if (typeof a.code !== 'string') throw new RunnerError('"code" must be a string.');
  const codeBytes = Buffer.byteLength(a.code, 'utf8');
  if (codeBytes > MAX_CODE_BYTES) throw new RunnerError(`Code is too large: ${codeBytes} bytes (limit ${MAX_CODE_BYTES} bytes = 100 KB).`);
  if (a.stdin !== undefined && a.stdin !== null && typeof a.stdin !== 'string') throw new RunnerError('"stdin" must be a string when given.');
  const stdin = a.stdin ?? '';
  const stdinBytes = Buffer.byteLength(stdin, 'utf8');
  if (stdinBytes > MAX_STDIN_BYTES) throw new RunnerError(`stdin is too large: ${stdinBytes} bytes (limit ${MAX_STDIN_BYTES} bytes = 100 KB).`);
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (a.timeoutMs !== undefined && a.timeoutMs !== null) {
    if (typeof a.timeoutMs !== 'number' || !Number.isFinite(a.timeoutMs) || a.timeoutMs <= 0) throw new RunnerError('"timeoutMs" must be a positive number of milliseconds.');
    timeoutMs = Math.min(Math.round(a.timeoutMs), MAX_TIMEOUT_MS);
  }
  return { language: a.language, code: a.code, stdin, timeoutMs };
}

/** Serialize runs: one program at a time. */
export function createQueue() {
  let tail = Promise.resolve();
  return (task) => {
    const result = tail.then(task, task);
    tail = result.catch(() => {});
    return result;
  };
}

async function removeDir(dir) {
  try {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (err) {
    process.stderr.write(`learn-runner: could not delete ${dir}: ${err.message}\n`);
  }
}

export function createRunner({ registry, platform = process.platform, tmpRoot = os.tmpdir(), maxBytes = DEFAULT_MAX_BYTES }) {
  const enqueue = createQueue();

  async function runOnce({ language, code, stdin, timeoutMs }) {
    const entry = registry.find(language);
    if (!entry) {
      const ids = registry.entries.map((e) => e.id).join(', ');
      throw new RunnerError(`Unknown language "${language}". Known languages: ${ids}.`);
    }
    const det = await registry.resolve(entry);
    if (!det?.available) throw new RunnerError(`${entry.label} is not available on this computer: ${det?.reason ?? 'not detected'}.`);
    const lang = det.variant;

    const started = Date.now();
    const deadline = started + timeoutMs;
    const dir = await mkdtemp(path.join(tmpRoot, 'learn-runner-'));
    try {
      const file = path.join(dir, fileNameFor(entry, code));
      await writeFile(file, code, 'utf8');
      const vars = { file, dir, exe: exePath(dir, platform), node: process.execPath };
      const env = buildEnv(lang, process.env, platform);
      const base = { cwd: dir, env, maxBytes, platform };
      const result = (r) => ({
        stdout: r.stdout,
        stderr: r.outputLimitHit ? `${r.stderr}\n[learn-runner] output limit exceeded; program stopped.` : r.stderr,
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        durationMs: Date.now() - started,
        truncated: r.truncated,
        language: entry.id,
      });
      const spawnFailed = (r, argv) => ({
        ...result(r),
        stderr: `[learn-runner] could not start ${argv[0]}: ${r.spawnError.message}`,
        exitCode: null,
      });

      if (lang.compile) {
        const argv = expandArgs(lang.compile, vars);
        const c = await execCommand(argv, { ...base, timeoutMs: deadline - Date.now() });
        if (c.spawnError) return spawnFailed(c, argv);
        if (c.timedOut || c.exitCode !== 0) {
          const r = result(c);
          r.stderr = `${r.stderr}${r.stderr.endsWith('\n') || !r.stderr ? '' : '\n'}[learn-runner] compile ${c.timedOut ? 'timed out' : `failed (exit code ${c.exitCode})`}.`;
          return r;
        }
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return { stdout: '', stderr: '[learn-runner] time budget used up by compilation.', exitCode: null, timedOut: true, durationMs: Date.now() - started, truncated: false, language: entry.id };
      }
      const argv = expandArgs(lang.run, vars);
      const r = await execCommand(argv, { ...base, timeoutMs: remaining, stdin });
      if (r.spawnError) return spawnFailed(r, argv);
      return result(r);
    } finally {
      await removeDir(dir);
    }
  }

  return {
    /** Validate then run (queued, one at a time). Throws RunnerError for caller mistakes. */
    run(args) {
      const normalized = normalizeArgs(args);
      return enqueue(() => runOnce(normalized));
    },
  };
}
