import { resolve } from 'node:path';
/**
 * CI's required R17 parity suite can exercise multiple independent benchmark
 * seeds before it reaches a verdict. On Windows Node 22, the 45-second
 * generic shard deadline terminated the third small-fixture retry, not an
 * assertion. Give that exact file a bounded longer default and run timing
 * suites before ordinary correctness shards. No test or threshold is waived.
 */
const priorities = [
  '/tests/r17a-min-cost-flow-potentials-parity.test.ts',
  '/tests/bench/bench-harness.test.ts',
  '/tests/bench/solver-hotpath-bench.test.ts',
  '/tests/r13-market-optimizations.test.ts',
  '/tests/ma-qaoa-long.test.ts',
  // All three real-worker correctness partitions retain the same 45s
  // per-file deadline, fixtures and assertions, with exclusive execution.
  '/tests/subspace-parallel.test.ts',
  '/tests/subspace-parallel-trajectory.test.ts',
  '/tests/subspace-parallel-lifecycle.test.ts',
  // The complete benchmark uses 1,000-task real platform paths. Preserve
  // its 45s deadline and assertions, but avoid unrelated shard competition.
  '/tests/regression/quality-benchmark-surface.test.ts',
];

function priority(file: string): number {
  const normalized = '/' + file.replaceAll('\\', '/').replace(/^\/+/, '');
  const index = priorities.findIndex((suffix) => normalized.endsWith(suffix));
  return index < 0 ? priorities.length : index;
}

export interface PlannedShard {
  readonly file: string;
  readonly timeoutMs: number;
}

export function buildShardPlan(
  files: readonly string[],
  explicitTimeoutMs?: number,
): PlannedShard[] {
  if (
    explicitTimeoutMs !== undefined &&
    (!Number.isSafeInteger(explicitTimeoutMs) || explicitTimeoutMs <= 0)
  )
    throw new RangeError('TEST_SHARD_TIMEOUT_MS must be a positive integer');
  if (new Set(files.map((file) => file.replaceAll('\\', '/'))).size !== files.length)
    throw new Error('duplicate shard file');
  return [...files]
    .sort((a, b) => priority(a) - priority(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map((file) => ({
      file,
      timeoutMs: explicitTimeoutMs ?? (priority(file) === 0 ? 180_000 : 45_000),
    }));
}

/** Explicit file filtering and legacy test-name selection are distinct.
 * When both are supplied, the legacy pattern is a Node test name filter.
 * Without an explicit selector, preserve the historical filename heuristic. */
export function selectShardTests(
  files: readonly string[],
  filePattern?: string,
  legacyPattern?: string,
  excludePattern?: string,
): { selectedTests: string[]; nameFilter: string | undefined } {
  if (filePattern !== undefined && !filePattern.trim())
    throw new RangeError('TEST_SHARD_FILE_PATTERN must not be empty');
  const legacyMatchesFile =
    filePattern === undefined && !!legacyPattern && files.some((f) => f.includes(legacyPattern));
  const matchingFiles = filePattern ?? (legacyMatchesFile ? legacyPattern : undefined);
  const selectedTests = files.filter(
    (file) =>
      (!matchingFiles || file.includes(matchingFiles)) &&
      (!excludePattern || !file.includes(excludePattern)),
  );
  if (selectedTests.length === 0)
    throw new Error(`Shard selector matched no test files: ${matchingFiles ?? '(all)'}`);
  return { selectedTests, nameFilter: legacyMatchesFile ? undefined : legacyPattern };
}

export function classifyShardOutcome(
  code: number | null,
  signal: NodeJS.Signals | null,
  timedOut: boolean,
): 'passed' | 'timeout' | 'test-failure' | 'signal' {
  if (timedOut) return 'timeout';
  if (signal !== null) return 'signal';
  return code === 0 ? 'passed' : 'test-failure';
}

/** Unlike the cumulative Node summary, a single entry-file summary does not
 * count the artificial file wrapper when no named test matched. */
export function parseShardSelectionSummary(raw: string, entryFile: string): number {
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length !== 1 || !lines[0])
    throw new RangeError('Missing or ambiguous entry-file test summary');
  const data: unknown = JSON.parse(lines[0]);
  if (
    typeof data !== 'object' ||
    data === null ||
    !('file' in data) ||
    typeof data.file !== 'string' ||
    resolve(data.file) !== resolve(entryFile) ||
    !('counts' in data) ||
    typeof data.counts !== 'object' ||
    data.counts === null
  )
    throw new RangeError('Entry-file test summary identity mismatch');
  const c = data.counts;
  if (
    !('passed' in c) ||
    typeof c.passed !== 'number' ||
    !Number.isSafeInteger(c.passed) ||
    c.passed < 0 ||
    !('tests' in c) ||
    typeof c.tests !== 'number' ||
    !Number.isSafeInteger(c.tests) ||
    c.tests < 0 ||
    c.passed > c.tests
  )
    throw new RangeError('Invalid entry-file test count');
  return c.passed;
}

/** Optional bounded process concurrency. Timing-sensitive suites always
 * complete exclusively before ordinary workers start. Return results in
 * plan order, even when the ordinary processes complete out of order. */
export async function runPlannedShards<T>(
  plan: readonly PlannedShard[],
  run: (shard: PlannedShard) => Promise<T>,
  concurrency = 1,
): Promise<T[]> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4)
    throw new RangeError('TEST_SHARD_CONCURRENCY must be an integer in [1,4]');
  if (new Set(plan.map((s) => s.file.replaceAll('\\', '/'))).size !== plan.length)
    throw new Error('Duplicate shard execution plan');
  const results = new Map<string, T>();
  const isolated = plan.filter((s) => priority(s.file) < priorities.length),
    ordinary = plan.filter((s) => priority(s.file) === priorities.length);
  for (const s of isolated) results.set(s.file, await run(s));
  let next = 0;
  async function worker() {
    while (next < ordinary.length) {
      const s = ordinary[next++]!;
      results.set(s.file, await run(s));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, ordinary.length) }, () => worker()));
  return plan.map((s) => {
    if (!results.has(s.file)) throw new Error('Incomplete shard execution plan');
    return results.get(s.file)!;
  });
}
