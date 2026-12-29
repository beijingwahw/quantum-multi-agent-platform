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
