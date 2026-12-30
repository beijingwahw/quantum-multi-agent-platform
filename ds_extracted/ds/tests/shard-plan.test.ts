import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildShardPlan, classifyShardOutcome, selectShardTests } from '../scripts/shard-plan.js';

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

test('explicit file selection and legacy name filtering are independent', () => {
  const files = ['tests/routing.test.ts', 'tests/frontier.test.ts'];
  assert.deepEqual(selectShardTests(files, 'routing'), {
    selectedTests: [files[0]],
    nameFilter: undefined,
  });
  assert.deepEqual(selectShardTests(files, 'routing', 'frontier'), {
    selectedTests: [files[0]],
    nameFilter: 'frontier',
  });
  assert.deepEqual(selectShardTests(files, undefined, 'frontier'), {
    selectedTests: [files[1]],
    nameFilter: undefined,
  });
  assert.deepEqual(selectShardTests(files, undefined, 'a case', 'frontier'), {
    selectedTests: [files[0]],
    nameFilter: 'a case',
  });
  assert.throws(() => selectShardTests(files, 'absent'), /matched no test files/);
  assert.throws(() => selectShardTests(files, 'routing', undefined, 'routing'), /matched no/);
  assert.throws(() => selectShardTests(files, ''), /must not be empty/);
});

test('shard timeout precedes external signals, then exit code', () => {
  assert.equal(classifyShardOutcome(0, null, false), 'passed');
  assert.equal(classifyShardOutcome(1, null, false), 'test-failure');
  assert.equal(classifyShardOutcome(null, 'SIGTERM', false), 'signal');
  assert.equal(classifyShardOutcome(null, null, false), 'test-failure');
  assert.equal(classifyShardOutcome(null, 'SIGTERM', true), 'timeout');
  assert.equal(classifyShardOutcome(0, null, true), 'timeout');
});
