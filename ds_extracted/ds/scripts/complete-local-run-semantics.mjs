import { readFile, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { replayShardRunEvidence } from './shard-run-evidence-replay.js';
import { replayCoverageRunEvidence } from './coverage-run-evidence-replay.mjs';
import { verifyCoverageLaneJournal } from './coverage-lane-journal.mjs';
import { assertMatchingLocalExecutionIdentity } from './local-execution-identity.mjs';
/** Independently replay raw native and correctness populations, rather than
 * treating successful child exit codes / preserved logs as sufficient. */
export async function verifyCompleteLocalRunSemantics(root, manifest) {
  if (manifest.status !== 'complete-success')
    return { status: 'non-success-local-run', scope: manifest.status };
  const read = async (id) => {
    const file = join(root, id + '.log'),
      metadata = await lstat(file);
    if (!metadata.isFile() || metadata.size > 50000000)
      throw new RangeError('Invalid bounded local semantic evidence ' + id);
    const bytes = await readFile(file);
    const expected = manifest.files.find((x) => x.file === id + '.log');
    if (
      bytes.length > 50000000 ||
      !expected ||
      expected.bytes !== bytes.length ||
      expected.sha256 !== createHash('sha256').update(bytes).digest('hex')
    )
      throw new RangeError('Local semantic bytes differ from verified manifest ' + id);
    return bytes.toString('utf8');
  };
  const coverageRaw = await read('coverage');
  const coverage = replayCoverageRunEvidence(coverageRaw);
  const shards = replayShardRunEvidence(await read('correctness-shards'));
  if (
    coverage.status !== 'verified-complete-success' ||
    shards.status !== 'verified-complete-success'
  )
    throw new RangeError('Independent complete native or correctness population replay failed');
  const laneFile = manifest.files.find(
    (x) => x.file === 'coverage-lane-checkpoint/coverage-checkpoint.json',
  );
  if (laneFile) {
    const checkpointRoot = join(root, 'coverage-lane-checkpoint'),
      path = join(checkpointRoot, 'coverage-checkpoint.json'),
      metadata = await lstat(path);
    if (!metadata.isFile() || metadata.size > 16000000)
      throw new RangeError('Invalid coverage lane journal');
    const bytes = await readFile(path);
    if (
      bytes.length !== laneFile.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== laneFile.sha256
    )
      throw new RangeError('Coverage lane journal integrity differs');
    const structured = [];
    for (const line of coverageRaw.split(/\r?\n/)) {
      if (!line.trim().startsWith('{')) continue;
      try {
        const v = JSON.parse(line);
        if (v && typeof v.kind === 'string') structured.push(v);
      } catch {
        /* Non-evidence reporter line. */
      }
    }
    const declared = structured.find((x) => x.kind === 'coverage-run-manifest');
    if (!declared) throw new RangeError('Coverage lane checkpoint missing original manifest');
    const originalManifest = { ...declared };
    delete originalManifest.kind;
    const replay = await verifyCoverageLaneJournal({
      root: process.cwd(),
      checkpointRoot,
      expectedCommit: manifest.sourceIdentity.commit,
      manifest: originalManifest,
    });
    assertMatchingLocalExecutionIdentity(
      manifest.executionIdentity,
      replay.journal.executionIdentity,
    );
    const events = structured.filter((x) =>
      ['coverage-timing-result', 'coverage-lane-result', 'coverage-artifact-retry'].includes(
        x.kind,
      ),
    );
    if (
      JSON.stringify(events) !== JSON.stringify(replay.events) ||
      !replay.journal.final ||
      !replay.journal.final.coveragePublished ||
      replay.journal.final.coverageGateFailures.length !== 0
    )
      throw new RangeError('Coverage complete lane receipt census differs');
  }
  const long = await read('ma-qaoa-long');
  const counts = Object.fromEntries(
    ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].map((key) => {
      const matches = [...long.matchAll(new RegExp('^(?:ℹ|#) ' + key + ' ([0-9]+)\\s*$', 'gm'))];
      if (matches.length !== 1)
        throw new RangeError('Invalid dedicated long test reporter population: ' + key);
      return [key, Number(matches[0][1])];
    }),
  );
  if (
    counts.tests !== 1 ||
    counts.pass !== 1 ||
    counts.fail !== 0 ||
    counts.cancelled !== 0 ||
    counts.skipped !== 0 ||
    counts.todo !== 0
  )
    throw new RangeError('Dedicated long test did not pass its complete one-test population');
  return {
    status: 'verified-complete-local-run-semantics',
    coverage: coverage.status,
    shards: shards.status,
    dedicatedLong: counts,
    scope: 'independent local log consistency, not signed remote CI attestation',
  };
}
