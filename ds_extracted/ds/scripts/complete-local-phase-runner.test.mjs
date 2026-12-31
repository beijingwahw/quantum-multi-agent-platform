import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runLocalVerificationPhase } from './complete-local-phase-runner.mjs';
test('real local verification children preserve passed, failed and timed-out evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'local-gate-runner-'));
  try {
    const run = (id, args, timeoutMs) =>
      runLocalVerificationPhase({
        id,
        args,
        cwd: dir,
        env: process.env,
        timeoutMs,
        logPath: join(dir, id + '.log'),
      });
    const passed = await run('pass', ['-e', "console.log('visible pass')"], 5000);
    assert.equal(passed.status, 'passed');
    assert.equal(passed.code, 0);
    assert.match(await readFile(join(dir, 'pass.log'), 'utf8'), /visible pass/);
    const failed = await run(
      'fail',
      ['-e', "console.error('visible failure');process.exitCode=1"],
      5000,
    );
    assert.equal(failed.status, 'failed');
    assert.equal(failed.code, 1);
    assert.match(await readFile(join(dir, 'fail.log'), 'utf8'), /visible failure/);
    const timed = await run('timeout', ['-e', 'setTimeout(()=>{},10000)'], 1000);
    assert.equal(timed.status, 'failed');
    assert.equal(timed.timedOut, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
