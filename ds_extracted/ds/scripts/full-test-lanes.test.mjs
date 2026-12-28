import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFullTestLanes,
  buildCoverageTestPlan,
  solverHotpathTimingFile,
  solverHotpathTimingSkipPattern,
} from './full-test-lanes.mjs';

const files = [
  'tests/bench/bench-harness.test.ts',
  solverHotpathTimingFile,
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
  assert.equal(lanes[3].files.length, 1);
  assert.deepEqual(buildFullTestLanes(files.map((p) => p.replaceAll('/', '\\'))), lanes);
});

test('missing and duplicate timing suites fail closed', () => {
  assert.throws(() => buildFullTestLanes(files.slice(1)), /missing required/);
  assert.throws(() => buildFullTestLanes([...files, files[0]]), /duplicate/);
  assert.throws(() => buildFullTestLanes(files.slice(0, 3)), /missing ordinary/);
});

test('coverage timing policy excludes only named wall-clock tests and retains numeric correctness', () => {
  const pattern = new RegExp(solverHotpathTimingSkipPattern);
  assert.ok(pattern.test('A/A 控制：同一实现双臂无判差（当次运行的测量器效度）'));
  assert.ok(pattern.test('A/B：索引实现（B）显著快于迭代器基线（A）——X1 结论经伪影对消复检成立'));
  assert.equal(pattern.test('前置：基线写法与生产实现数值一致'), false);
  assert.throws(
    () => buildFullTestLanes(files.filter((file) => file !== solverHotpathTimingFile)),
    /missing required/,
  );
});

test('coverage plan preserves the independent timing gate and all correctness files', () => {
  const ci = buildCoverageTestPlan(files, true),
    local = buildCoverageTestPlan(files, false);
  assert.deepEqual(ci.uninstrumentedTimingFiles, [solverHotpathTimingFile]);
  assert.deepEqual(
    ci.instrumentedFiles,
    [...files].filter((file) => file !== 'tests/ma-qaoa-long.test.ts').sort(),
  );
  assert.deepEqual(local.instrumentedFiles, [...files].sort());
  assert.ok(new RegExp(ci.skipPattern).test('140×160 WDP 实例族：A/A 效度前置 + 交错 A/B 平价'));
  assert.equal(
    new RegExp(local.skipPattern).test('140×160 WDP 实例族：A/A 效度前置 + 交错 A/B 平价'),
    false,
  );
  assert.throws(
    () =>
      buildCoverageTestPlan(
        files.filter((f) => f !== solverHotpathTimingFile),
        true,
      ),
    /missing required/,
  );
  assert.throws(
    () =>
      buildCoverageTestPlan(
        files.filter((f) => f !== 'tests/ma-qaoa-long.test.ts'),
        true,
      ),
    /Missing dedicated/,
  );
});
