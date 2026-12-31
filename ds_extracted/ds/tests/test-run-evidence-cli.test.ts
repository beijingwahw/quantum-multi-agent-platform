import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeShardRunManifest, summarizeShardRun } from '../scripts/shard-run-evidence.js';
test('offline evidence CLI distinguishes success, incomplete and test failure without rerunning anything', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qm-evidence-'));
  try {
    const manifest = makeShardRunManifest([{ file: 'a', timeoutMs: 100 }], undefined, 1),
      start = JSON.stringify({ kind: 'shard-run-manifest', ...manifest }),
      file = join(dir, 'log');
    const run = (kind: string) =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/verify-test-run-evidence.mjs', kind, file],
        { encoding: 'utf8' },
      );
    const emit = (failureKind: 'passed' | 'timeout', final: boolean) => {
      const record = { file: 'a', failureKind, matchedPassed: null },
        lines = [
          start,
          JSON.stringify({ kind: 'shard-run-record', ...record, planDigest: manifest.planDigest }),
        ];
      if (final)
        lines.push(
          JSON.stringify({ kind: 'shard-run-summary', ...summarizeShardRun(manifest, [record]) }),
        );
      writeFileSync(file, lines.join('\n'));
    };
    emit('passed', true);
    assert.equal(run('shards').status, 0);
    emit('timeout', true);
    assert.equal(run('shards').status, 1);
    emit('passed', false);
    assert.equal(run('shards').status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
