import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
/** Execute exactly one declared Node command, keep its stdout/stderr log
 * and explicit outcome. No retry or replacement hides a failed phase. */
export async function runLocalVerificationPhase({ id, args, cwd, env, timeoutMs, logPath }) {
  if (!id || !Array.isArray(args) || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
    throw new RangeError('Invalid local verification phase');
  const log = createWriteStream(logPath, { flags: 'wx' }),
    start = Date.now(),
    child = spawn(process.execPath, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  let timedOut = false,
    spawnError = null;
  child.on('error', (error) => {
    spawnError = error.message;
  });
  const timer = setTimeout(() => {
    timedOut = true;
    if (!child.pid) return;
    try {
      if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }, timeoutMs);
  const closed = await new Promise((resolveClose) =>
    child.once('close', (code, signal) => resolveClose({ code, signal })),
  );
  clearTimeout(timer);
  log.end();
  await finished(log);
  return {
    id,
    ...closed,
    timedOut,
    spawnError,
    durationMs: Date.now() - start,
    status: closed.code === 0 && !timedOut && !spawnError ? 'passed' : 'failed',
  };
}
