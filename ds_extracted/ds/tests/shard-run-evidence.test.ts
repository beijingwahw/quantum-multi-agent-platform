import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeShardRunManifest, summarizeShardRun } from '../scripts/shard-run-evidence.js';
test('an incomplete CI log cannot be classified as a passing planned shard run', () => {
  const manifest = makeShardRunManifest(
      [
        { file: 'tests/a.test.ts', timeoutMs: 45000 },
        { file: 'tests/b.test.ts', timeoutMs: 45000 },
      ],
      undefined,
      2,
    ),
    record = { file: 'tests/a.test.ts', failureKind: 'passed' as const, matchedPassed: null };
  const partial = summarizeShardRun(manifest, [record]);
  assert.equal(partial.status, 'incomplete');
  assert.equal(partial.total, 2);
  assert.equal(partial.completed, 1);
  assert.equal(partial.remaining, 1);
  assert.equal(
    summarizeShardRun(manifest, [record, { ...record, file: 'tests/b.test.ts' }]).status,
    'complete-success',
  );
  assert.throws(() => summarizeShardRun(manifest, [record, record]), /duplicate/);
  assert.throws(
    () => summarizeShardRun({ ...manifest, planDigest: '0'.repeat(64) }, [record]),
    /digest/,
  );
});
test('named selection requires authentic matched counts and complete failures retain their classifications', () => {
  const manifest = makeShardRunManifest(
    [
      { file: 'a', timeoutMs: 10 },
      { file: 'b', timeoutMs: 20 },
    ],
    'target',
    1,
  );
  assert.equal(
    summarizeShardRun(manifest, [
      { file: 'a', failureKind: 'passed', matchedPassed: 0 },
      { file: 'b', failureKind: 'passed', matchedPassed: 0 },
    ]).status,
    'complete-failure',
  );
  assert.throws(
    () => summarizeShardRun(manifest, [{ file: 'a', failureKind: 'passed', matchedPassed: null }]),
    /evidence/,
  );
  const result = summarizeShardRun(manifest, [
    { file: 'a', failureKind: 'timeout', matchedPassed: null },
    { file: 'b', failureKind: 'signal', matchedPassed: null },
  ]);
  assert.equal(result.status, 'complete-failure');
  assert.equal(result.failureCounts.timeout, 1);
  assert.equal(result.failureCounts.signal, 1);
});
