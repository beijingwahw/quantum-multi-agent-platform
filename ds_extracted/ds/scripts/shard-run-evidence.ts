import { createHash } from 'node:crypto';
import type { PlannedShard } from './shard-plan.js';
export type ShardFailureKind =
  'passed' | 'timeout' | 'test-failure' | 'signal' | 'selection-evidence-missing' | 'spawn-error';
export interface ShardRunRecord {
  readonly file: string;
  readonly failureKind: ShardFailureKind;
  readonly matchedPassed: number | null;
}
export interface ShardRunManifest {
  readonly schema: 'shard-run-manifest-v1';
  readonly files: readonly PlannedShard[];
  readonly nameFilter: string | null;
  readonly concurrency: number;
  readonly planDigest: string;
}
function canonicalPlan(plan: readonly PlannedShard[]) {
  const files = plan.map((x) => ({ file: x.file.replaceAll('\\', '/'), timeoutMs: x.timeoutMs }));
  if (
    !files.length ||
    new Set(files.map((x) => x.file)).size !== files.length ||
    files.some((x) => !x.file || !Number.isSafeInteger(x.timeoutMs) || x.timeoutMs < 1)
  )
    throw new RangeError('Invalid shard evidence plan');
  return files;
}
function digest(files: readonly PlannedShard[], nameFilter: string | null, concurrency: number) {
  return createHash('sha256')
    .update(JSON.stringify(['shard-run-manifest-v1', files, nameFilter, concurrency]))
    .digest('hex');
}
/** Announce the complete intended plan before spawning any test so a
 * canceled CI job has an explicit denominator and request-bound digest.
 * This changes no selected test or process deadline. */
export function makeShardRunManifest(
  plan: readonly PlannedShard[],
  nameFilter: string | undefined,
  concurrency: number,
): ShardRunManifest {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4)
    throw new RangeError('Invalid shard evidence concurrency');
  const files = canonicalPlan(plan),
    filter = nameFilter === undefined || nameFilter === '' ? null : nameFilter;
  return {
    schema: 'shard-run-manifest-v1',
    files,
    nameFilter: filter,
    concurrency,
    planDigest: digest(files, filter, concurrency),
  };
}
/** A partial log can be counted but cannot be labeled successful.
 * Reject duplicates, unknown files, invalid named-selection evidence and
 * a changed manifest digest. Count failures by their actual class. */
export function summarizeShardRun(manifest: ShardRunManifest, records: readonly ShardRunRecord[]) {
  const files = canonicalPlan(manifest.files),
    filter = manifest.nameFilter;
  if (
    !Object.is(manifest.schema, 'shard-run-manifest-v1') ||
    !Number.isSafeInteger(manifest.concurrency) ||
    manifest.concurrency < 1 ||
    manifest.concurrency > 4 ||
    manifest.planDigest !== digest(files, filter, manifest.concurrency)
  )
    throw new RangeError('Invalid shard run manifest digest');
  const expected = new Set(files.map((x) => x.file)),
    seen = new Set<string>(),
    failureCounts: Record<Exclude<ShardFailureKind, 'passed'>, number> = {
      timeout: 0,
      'test-failure': 0,
      signal: 0,
      'selection-evidence-missing': 0,
      'spawn-error': 0,
    };
  let pass = 0,
    fail = 0,
    matchedPassed = 0,
    noMatchShards = 0;
  for (const x of records) {
    const file = x.file.replaceAll('\\', '/');
    if (!expected.has(file) || seen.has(file))
      throw new RangeError('Unexpected or duplicate shard record');
    seen.add(file);
    if (x.failureKind === 'passed') {
      if (filter !== null) {
        if (
          x.matchedPassed === null ||
          !Number.isSafeInteger(x.matchedPassed) ||
          x.matchedPassed < 0
        )
          throw new RangeError('Missing named shard selection evidence');
        matchedPassed += x.matchedPassed;
        if (x.matchedPassed === 0) noMatchShards++;
        else pass++;
      } else {
        if (x.matchedPassed !== null) throw new RangeError('Unexpected name-filter count');
        pass++;
      }
    } else {
      if (!Object.hasOwn(failureCounts, x.failureKind))
        throw new RangeError('Unknown shard failure class');
      failureCounts[x.failureKind]++;
      fail++;
    }
  }
  const total = files.length,
    remaining = total - seen.size,
    emptyNameSelection = filter !== null && matchedPassed === 0,
    status =
      remaining > 0
        ? ('incomplete' as const)
        : fail > 0 || emptyNameSelection
          ? ('complete-failure' as const)
          : ('complete-success' as const);
  return {
    status,
    planDigest: manifest.planDigest,
    pass,
    fail,
    total,
    completed: seen.size,
    remaining,
    failureCounts,
    ...(filter !== null ? { matchedPassed, noMatchShards, emptyNameSelection } : {}),
  };
}
