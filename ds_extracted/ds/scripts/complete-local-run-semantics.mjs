import { readFile, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { replayShardRunEvidence } from './shard-run-evidence-replay.js';
import { replayCoverageRunEvidence } from './coverage-run-evidence-replay.mjs';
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
  const coverage = replayCoverageRunEvidence(await read('coverage'));
  const shards = replayShardRunEvidence(await read('correctness-shards'));
  if (
    coverage.status !== 'verified-complete-success' ||
    shards.status !== 'verified-complete-success'
  )
    throw new RangeError('Independent complete native or correctness population replay failed');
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
