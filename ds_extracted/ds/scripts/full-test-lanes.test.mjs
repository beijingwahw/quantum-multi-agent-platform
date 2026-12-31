import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFullTestLanes,
  partitionOrdinaryTestLanes,
  portableCommandLineUpperUnits,
  assertPortableTestCommand,
  ordinaryFileArgumentBudget,
  portableCommandLineLimit,
  buildCoverageTestPlan,
  solverHotpathTimingFile,
  solverHotpathTimingSkipPattern,
  benchHarnessTimingFile,
  benchHarnessTimingSkipPattern,
  marketTimingFile,
  marketTimingSkipPattern,
} from './full-test-lanes.mjs';

const files = [
  'tests/bench/bench-harness.test.ts',
  solverHotpathTimingFile,
  'tests/r17a-min-cost-flow-potentials-parity.test.ts',
  marketTimingFile,
  'tests/core.test.ts',
  'tests/ma-qaoa-long.test.ts',
];

test('every ordinary and timing suite runs exactly once', () => {
  const lanes = buildFullTestLanes(files);
  assert.deepEqual(lanes.flatMap((lane) => lane.files).sort(), [...files].sort());
  assert.equal(lanes[0].name, 'tests/r17a-min-cost-flow-potentials-parity.test.ts');
  assert.equal(lanes[0].files.length, 1);
  assert.equal(lanes[1].files.length, 1);
  assert.equal(lanes[2].files.length, 1);
  assert.deepEqual(lanes[3].files, [marketTimingFile]);
  assert.deepEqual(lanes[4].files, ['tests/ma-qaoa-long.test.ts']);
  assert.equal(lanes[5].name, 'ordinary');
  assert.equal(lanes[5].files.length, 1);
  assert.deepEqual(buildFullTestLanes(files.map((p) => p.replaceAll('/', '\\'))), lanes);
});

test('missing and duplicate timing suites fail closed', () => {
  assert.throws(() => buildFullTestLanes(files.slice(1)), /missing required/);
  assert.throws(() => buildFullTestLanes([...files, files[0]]), /duplicate/);
  assert.throws(() => buildFullTestLanes(files.slice(0, 4)), /missing ordinary/);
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
  assert.deepEqual(ci.uninstrumentedTimingFiles, [
    benchHarnessTimingFile,
    solverHotpathTimingFile,
    marketTimingFile,
  ]);
  assert.deepEqual(local.uninstrumentedTimingFiles, ci.uninstrumentedTimingFiles);
  const market = new RegExp(marketTimingSkipPattern);
  assert.ok(market.test('性能烟囱:预算紧 λ 二分与 60 批大脑模拟在宽松上界内完成'));
  assert.ok(new RegExp(ci.skipPattern).test(marketTimingSkipPattern));
  assert.equal(market.test('批量结算 + 单任务入口:taskId 序列与支付逐位不变'), false);
  assert.throws(
    () =>
      buildCoverageTestPlan(
        files.filter((f) => f !== marketTimingFile),
        true,
      ),
    /missing required/,
  );
  const harness = new RegExp(benchHarnessTimingSkipPattern);
  for (const name of [
    '① A/A 效度：相同双臂判 no-difference',
    '② 灵敏度·大效应：2 倍工作负载被判 b-slower',
    '③ 灵敏度·小效应：+25% 工作负载仍可判',
    '⑥ 前置守卫·分辨率：亚分辨率负载',
  ])
    assert.ok(harness.test(name));
  for (const name of [
    '④ 次序随机化',
    '⑤ MAD 围栏',
    '⑦ 分层估计',
    '⑥ 前置守卫·漂移',
    '⑧ 单层退化守卫',
  ])
    assert.equal(harness.test(name), false);
  assert.throws(
    () =>
      buildCoverageTestPlan(
        files.filter((f) => f !== benchHarnessTimingFile),
        true,
      ),
    /missing required/,
  );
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

test('all worker-heavy correctness suites are isolated and remain in the same coverage population', () => {
  const heavy = [
    'tests/subspace-parallel.test.ts',
    'tests/subspace-parallel-trajectory.test.ts',
    'tests/subspace-parallel-lifecycle.test.ts',
    'tests/ma-qaoa.test.ts',
    'tests/ma-qaoa-long.test.ts',
  ];
  const extended = [...files, ...heavy.slice(0, 4)];
  const full = buildFullTestLanes(extended);
  assert.deepEqual(
    full.slice(4, 4 + heavy.length).map((lane) => lane.files),
    heavy.map((file) => [file]),
  );
  assert.throws(
    () => buildFullTestLanes(extended.filter((f) => f !== heavy[1])),
    /missing required isolated subspace/,
  );
  assert.throws(
    () =>
      buildCoverageTestPlan(
        extended.filter((f) => f !== heavy[2]),
        true,
      ),
    /missing required isolated subspace/,
  );
  for (const ci of [false, true]) {
    const plan = buildCoverageTestPlan(extended, ci);
    const wanted = ci ? heavy.slice(0, 4) : heavy;
    assert.deepEqual(
      plan.instrumentedLanes.slice(0, wanted.length).map((lane) => lane.files),
      wanted.map((file) => [file]),
    );
    assert.deepEqual(
      plan.instrumentedLanes.flatMap((lane) => lane.files).sort(),
      plan.instrumentedFiles,
    );
  }
});

test('large discovered test census stays within conservative Windows command line bound without loss', () => {
  const many = Array.from(
    { length: 1300 },
    (_, i) => `tests/long research population/量子-${String(i).padStart(4, '0')}-fixture.test.ts`,
  );
  const extended = [...files, ...many],
    expected = [...extended].sort();
  const full = buildFullTestLanes(extended),
    coverage = buildCoverageTestPlan(extended, true);
  assert.deepEqual(full.flatMap((x) => x.files).sort(), expected);
  assert.deepEqual(
    coverage.instrumentedLanes.flatMap((x) => x.files).sort(),
    coverage.instrumentedFiles,
  );
  assert.ok(full.filter((x) => x.name.startsWith('ordinary')).length > 1);
  assert.ok(coverage.instrumentedLanes.filter((x) => x.name.startsWith('ordinary')).length > 1);
  const exe = 'C:\\Program Files\\Node\\node.exe';
  for (const lane of [...full, ...coverage.instrumentedLanes]) {
    const args = [
      '--import',
      'tsx',
      '--test',
      `--test-skip-pattern=${coverage.skipPattern}`,
      ...lane.files,
    ];
    assert.ok(portableCommandLineUpperUnits(exe, args) <= portableCommandLineLimit);
    assert.doesNotThrow(() => assertPortableTestCommand(exe, args));
  }
  assert.throws(
    () => assertPortableTestCommand(exe, ['x'.repeat(portableCommandLineLimit)]),
    /portable Windows/,
  );
  assert.throws(
    () => partitionOrdinaryTestLanes(['x'.repeat(ordinaryFileArgumentBudget)]),
    /Single test path/,
  );
  assert.deepEqual(
    partitionOrdinaryTestLanes(['a', 'bb', 'ccc'], 10).flatMap((x) => x.files),
    ['a', 'bb', 'ccc'],
  );
});
