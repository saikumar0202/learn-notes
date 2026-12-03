// Spawn one command safely: no shell, hidden window, capped output,
// whole-process-tree kill on timeout.
import { spawn } from 'node:child_process';

export const DEFAULT_MAX_BYTES = 64 * 1024;
// If a program keeps printing far past the cap, stop it early instead of
// burning CPU until the timeout.
const HARD_OUTPUT_FACTOR = 16;

/** Arguments for taskkill that end a process and all of its children. */
export function taskkillArgs(pid) {
  return ['/pid', String(pid), '/T', '/F'];
}

/** Kill a process tree. Windows: taskkill /T /F. POSIX: SIGKILL the process group. */
export function killTree(child, platform = process.platform, spawnFn = spawn) {
  if (!child || child.pid === undefined) return;
  if (platform === 'win32') {
    try {
      const k = spawnFn('taskkill', taskkillArgs(child.pid), { shell: false, windowsHide: true, stdio: 'ignore' });
      k.on('error', () => { try { child.kill('SIGKILL'); } catch {} });
    } catch {
      try { child.kill('SIGKILL'); } catch {}
    }
    return;
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch {
    try { child.kill('SIGKILL'); } catch {}
  }
}

/** Spawn options used for every child (exported for tests). */
export function spawnOptions({ cwd, env, platform = process.platform }) {
  return {
    cwd,
    env,
    shell: false,
    windowsHide: true,
    // own process group on POSIX so the whole tree can be killed
    detached: platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
  };
}

class Capped {
  constructor(max) { this.max = max; this.chunks = []; this.kept = 0; this.total = 0; }
  push(buf) {
    this.total += buf.length;
    if (this.kept >= this.max) return;
    const take = buf.subarray(0, this.max - this.kept);
    this.chunks.push(take);
    this.kept += take.length;
  }
  get truncated() { return this.total > this.max; }
  text() { return Buffer.concat(this.chunks).toString('utf8'); }
}

/**
 * @returns {Promise<{stdout:string, stderr:string, exitCode:number|null, signal:string|null,
 *   timedOut:boolean, truncated:boolean, outputLimitHit:boolean, durationMs:number, spawnError?:Error}>}
 */
export function execCommand(argv, { cwd, env, timeoutMs, stdin, maxBytes = DEFAULT_MAX_BYTES, platform = process.platform } = {}) {
  const started = Date.now();
  return new Promise((resolve) => {
    const out = new Capped(maxBytes);
    const err = new Capped(maxBytes);
    let timedOut = false;
    let outputLimitHit = false;
    let settled = false;
    let child;
    let timer;
    let graceTimer;

    const finish = (extra) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      resolve({
        stdout: out.text(),
        stderr: err.text(),
        exitCode: null,
        signal: null,
        timedOut,
        truncated: out.truncated || err.truncated,
        outputLimitHit,
        durationMs: Date.now() - started,
        ...extra,
      });
    };

    try {
      child = spawn(argv[0], argv.slice(1), spawnOptions({ cwd, env, platform }));
    } catch (e) {
      finish({ spawnError: e });
      return;
    }

    const stop = () => {
      killTree(child, platform);
      // If something still holds the pipes open after the kill, give up on them.
      graceTimer ??= setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish({ exitCode: child.exitCode, signal: child.signalCode });
      }, 3000);
    };
    timer = setTimeout(() => { timedOut = true; stop(); }, Math.max(1, timeoutMs));

    const onData = (cap) => (buf) => {
      cap.push(buf);
      if (!outputLimitHit && out.total + err.total > maxBytes * HARD_OUTPUT_FACTOR) {
        outputLimitHit = true;
        stop();
      }
    };
    child.stdout.on('data', onData(out));
    child.stderr.on('data', onData(err));
    child.on('error', (e) => finish({ spawnError: e }));
    child.on('close', (code, signal) => finish({ exitCode: code, signal }));

    child.stdin.on('error', () => {}); // EPIPE if the program exits without reading
    if (stdin) child.stdin.end(stdin); else child.stdin.end();
  });
}
