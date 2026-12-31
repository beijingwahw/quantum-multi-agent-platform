import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { makeCoverageRunManifest, summarizeCoverageRun } from './coverage-run-evidence.mjs';
import { makeShardRunManifest, summarizeShardRun } from './shard-run-evidence.js';
import { verifyCompleteLocalRunSemantics } from './complete-local-run-semantics.mjs';
test('semantic replay independently rejects truncated populations and wrong dedicated long reporter even with updated byte hashes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'local-semantic-evidence-'));
  try {
    const coverage = makeCoverageRunManifest(
      {
        uninstrumentedTimingFiles: ['a'],
        instrumentedFiles: ['b'],
        instrumentedLanes: [{ name: 'b', files: ['b'] }],
        skipPattern: 'timing',
      },
      true,
    );
    const events = [
      {
        kind: 'coverage-timing-result',
        file: 'a',
        code: 0,
        signal: null,
        spawnError: false,
        planDigest: coverage.planDigest,
      },
      {
        kind: 'coverage-lane-result',
        name: 'b',
        attempt: 1,
        code: 0,
        signal: null,
        spawnError: false,
        planDigest: coverage.planDigest,
      },
    ];
    const coverageFinal = {
      kind: 'coverage-run-summary',
      ...summarizeCoverageRun(coverage, events, {
        attempts: 1,
        coveragePublished: true,
        coverageGateFailures: [],
      }),
    };
    const shard = makeShardRunManifest([{ file: 'a', timeoutMs: 10 }], undefined, 1);
    const records = [{ file: 'a', failureKind: 'passed', matchedPassed: null }];
    const shardFinal = { kind: 'shard-run-summary', ...summarizeShardRun(shard, records) };
    const validShard = [
      { kind: 'shard-run-manifest', ...shard },
      { kind: 'shard-run-record', ...records[0], planDigest: shard.planDigest },
      shardFinal,
    ]
      .map((x) => JSON.stringify(x))
      .join('\n');
    const validCoverage = [{ kind: 'coverage-run-manifest', ...coverage }, ...events, coverageFinal]
      .map((x) => JSON.stringify(x))
      .join('\n');
    const long = 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\n';
    const entries = [];
    const save = async (id, raw) => {
      const file = id + '.log',
        bytes = Buffer.from(raw);
      await writeFile(join(root, file), bytes);
      const item = {
        file,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      };
      const i = entries.findIndex((x) => x.file === file);
      if (i < 0) entries.push(item);
      else entries[i] = item;
    };
    await save('coverage', validCoverage);
    await save('correctness-shards', validShard);
    await save('ma-qaoa-long', long);
    const manifest = { status: 'complete-success', files: entries };
    assert.equal(
      (await verifyCompleteLocalRunSemantics(root, manifest)).status,
      'verified-complete-local-run-semantics',
    );
    await save('correctness-shards', JSON.stringify({ kind: 'shard-run-manifest', ...shard }));
    await assert.rejects(
      () => verifyCompleteLocalRunSemantics(root, manifest),
      /population replay failed/,
    );
    await save('correctness-shards', validShard);
    await save('ma-qaoa-long', long.replace('pass 1', 'pass 0'));
    await assert.rejects(() => verifyCompleteLocalRunSemantics(root, manifest), /did not pass/);
    assert.equal(
      (await verifyCompleteLocalRunSemantics(root, { status: 'failed-or-incomplete' })).status,
      'non-success-local-run',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
