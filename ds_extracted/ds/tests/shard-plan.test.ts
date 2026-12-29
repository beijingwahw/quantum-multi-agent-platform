import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildShardPlan } from '../scripts/shard-plan.js';

test('required timing shards run first with only R17 given a longer default deadline', () => {
  const timing = [
    'tests/r17a-min-cost-flow-potentials-parity.test.ts',
    'tests/bench/bench-harness.test.ts',
    'tests/bench/solver-hotpath-bench.test.ts',
  ];
  const ordinary = ['tests/a.test.ts', 'tests/z.test.ts'];
  const all = [...ordinary, ...timing];
  assert.deepEqual(
    buildShardPlan(all).map((x) => x.file),
    [...timing, ...ordinary],
  );
  assert.deepEqual(
    buildShardPlan(all).map((x) => x.timeoutMs),
    [180000, 45000, 45000, 45000, 45000],
  );
  const windows = all.map((file) => 'D:\\checkout\\' + file.replaceAll('/', '\\'));
  assert.deepEqual(
    buildShardPlan(windows).map((x) => x.timeoutMs),
    [180000, 45000, 45000, 45000, 45000],
  );
  assert.deepEqual(
    buildShardPlan([ordinary[0]!]).map((x) => x.timeoutMs),
    [45000],
  );
});

test('explicit deadlines remain authoritative and duplicate files fail closed', () => {
  const files = ['tests/r17a-min-cost-flow-potentials-parity.test.ts', 'tests/ordinary.test.ts'];
  assert.deepEqual(
    buildShardPlan(files, 3000).map((x) => x.timeoutMs),
    [3000, 3000],
  );
  assert.throws(() => buildShardPlan(files, 0), /positive integer/);
  assert.throws(() => buildShardPlan([files[0]!, files[0]!.replaceAll('/', '\\')]), /duplicate/);
});
