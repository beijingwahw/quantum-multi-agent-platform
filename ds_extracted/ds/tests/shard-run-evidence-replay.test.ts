import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeShardRunManifest, summarizeShardRun } from '../scripts/shard-run-evidence.js';
import { replayShardRunEvidence } from '../scripts/shard-run-evidence-replay.js';
test('raw interrupted log is incomplete despite passing observed records and forged summary is rejected', () => {
  const manifest = makeShardRunManifest(
      [
        { file: 'a', timeoutMs: 10 },
        { file: 'b', timeoutMs: 10 },
      ],
      undefined,
      1,
    ),
    records = [
      { file: 'a', failureKind: 'passed' as const, matchedPassed: null },
      { file: 'b', failureKind: 'passed' as const, matchedPassed: null },
    ],
    start = JSON.stringify({ kind: 'shard-run-manifest', ...manifest }),
    lines = records.map((x) =>
      JSON.stringify({ kind: 'shard-run-record', ...x, planDigest: manifest.planDigest }),
    ),
    final = JSON.stringify({ kind: 'shard-run-summary', ...summarizeShardRun(manifest, records) });
  assert.equal(
    replayShardRunEvidence([start, 'test output', lines[0]].join('\n')).status,
    'incomplete-evidence',
  );
  assert.equal(replayShardRunEvidence([start, ...lines].join('\n')).status, 'incomplete-evidence');
  assert.equal(
    replayShardRunEvidence([start, ...lines, final].join('\n')).status,
    'verified-complete-success',
  );
  assert.equal(
    replayShardRunEvidence([start, lines[0], final].join('\n')).status,
    'invalid-evidence',
  );
  assert.equal(
    replayShardRunEvidence([start, ...lines, lines[0], final].join('\n')).status,
    'invalid-evidence',
  );
});
