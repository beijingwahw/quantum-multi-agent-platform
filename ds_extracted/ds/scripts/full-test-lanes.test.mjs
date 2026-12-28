import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFullTestLanes } from './full-test-lanes.mjs';

const files = [
  'tests/bench/bench-harness.test.ts',
  'tests/r17a-min-cost-flow-potentials-parity.test.ts',
  'tests/core.test.ts',
  'tests/ma-qaoa-long.test.ts',
];

test('every ordinary and timing suite runs exactly once', () => {
  const lanes = buildFullTestLanes(files);
  assert.deepEqual(lanes.flatMap((lane) => lane.files).sort(), [...files].sort());
  assert.equal(lanes[0].files.length, 2);
  assert.equal(lanes[1].files.length, 1);
  assert.equal(lanes[2].files.length, 1);
  assert.deepEqual(buildFullTestLanes(files.map((p) => p.replaceAll('/', '\\'))), lanes);
});

test('missing and duplicate timing suites fail closed', () => {
  assert.throws(() => buildFullTestLanes(files.slice(1)), /missing required/);
  assert.throws(() => buildFullTestLanes([...files, files[0]]), /duplicate/);
  assert.throws(() => buildFullTestLanes(files.slice(0, 2)), /missing ordinary/);
});
