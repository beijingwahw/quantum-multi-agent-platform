/** Timing assertions must run without concurrent application suites. */
export const benchHarnessTimingFile = 'tests/bench/bench-harness.test.ts';
export const benchHarnessTimingSkipPattern =
  '① A/A 效度：相同双臂判 no-difference|② 灵敏度·大效应：2 倍工作负载被判 b-slower|③ 灵敏度·小效应：\\+25% 工作负载仍可判|⑥ 前置守卫·分辨率：亚分辨率负载';
export const solverHotpathTimingFile = 'tests/bench/solver-hotpath-bench.test.ts';
// Only the two wall-clock assertions; numerical equality remains instrumented.
export const solverHotpathTimingSkipPattern =
  'A/A 控制：同一实现双臂无判差|A/B：索引实现（B）显著快于迭代器基线（A）';
export const marketTimingFile = 'tests/r13-market-optimizations.test.ts';
export const marketTimingSkipPattern = '性能烟囱:预算紧 λ 二分与 60 批大脑模拟在宽松上界内完成';
// These correctness suites spawn substantial worker populations. They remain
// instrumented for coverage, but should not compete with unrelated test files.
const subspaceWorkerHeavy = [
  'tests/subspace-parallel.test.ts',
  'tests/subspace-parallel-trajectory.test.ts',
  'tests/subspace-parallel-lifecycle.test.ts',
];
const workerHeavy = [...subspaceWorkerHeavy, 'tests/ma-qaoa.test.ts', 'tests/ma-qaoa-long.test.ts'];
function checkSubspacePopulation(files) {
  if (
    subspaceWorkerHeavy.some((file) => files.includes(file)) &&
    !subspaceWorkerHeavy.every((file) => files.includes(file))
  )
    throw new Error('missing required isolated subspace worker suite');
}
const isolated = [
  benchHarnessTimingFile,
  solverHotpathTimingFile,
  'tests/r17a-min-cost-flow-potentials-parity.test.ts',
  marketTimingFile,
];

/** CreateProcessW has a 32,767 UTF-16 code-unit command-line limit,
 * including the terminating NUL. Count twice every argument's UTF-16
 * length plus quote/separator overhead: this conservatively bounds Node's
 * standard Windows quoting/escaping even for backslashes and quotes.
 * The ordinary-file budget leaves ample headroom for the executable and
 * node flags. Use one deterministic plan on every platform. */
export const portableCommandLineLimit = 32767;
export const ordinaryFileArgumentBudget = 20000;
const argumentUpperUnits = (arg) => {
  if (typeof arg !== 'string' || arg.includes(String.fromCharCode(0)))
    throw new Error('Invalid test command argument');
  return 2 * arg.length + 3;
};
export function portableCommandLineUpperUnits(executable, args) {
  return 1 + [executable, ...args].reduce((sum, arg) => sum + argumentUpperUnits(arg), 0);
}
export function assertPortableTestCommand(executable, args) {
  if (portableCommandLineUpperUnits(executable, args) > portableCommandLineLimit)
    throw new Error('Test command exceeds portable Windows command-line budget');
}
/** Split the sorted ordinary population into complete sequential lanes.
 * Never drop, duplicate or glob-expand a discovered test file. */
export function partitionOrdinaryTestLanes(files, budget = ordinaryFileArgumentBudget) {
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > ordinaryFileArgumentBudget)
    throw new Error('Invalid ordinary test argument budget');
  if (!Array.isArray(files) || files.length === 0) throw new Error('missing ordinary tests');
  const batches = [];
  let batch = [],
    used = 0;
  for (const file of files) {
    const cost = argumentUpperUnits(file);
    if (cost > budget) throw new Error('Single test path exceeds ordinary argument budget');
    if (used + cost > budget) {
      batches.push(batch);
      batch = [];
      used = 0;
    }
    batch.push(file);
    used += cost;
  }
  if (batch.length > 0) batches.push(batch);
  return batches.map((files, i) => ({
    name: batches.length === 1 ? 'ordinary' : `ordinary-${i + 1}-of-${batches.length}`,
    files,
  }));
}

/** Every discovered test appears exactly once; missing timing fixtures fail. */
export function buildFullTestLanes(files) {
  const normalized = files.map((file) => file.replaceAll('\\', '/')).sort();
  checkSubspacePopulation(normalized);
  if (new Set(normalized).size !== normalized.length) throw new Error('duplicate test file');
  if (isolated.some((file) => !normalized.includes(file))) {
    throw new Error('missing required isolated timing suite');
  }
  const heavy = workerHeavy.filter((file) => normalized.includes(file));
  const ordinary = normalized.filter((file) => !isolated.includes(file) && !heavy.includes(file));
  if (ordinary.length === 0) throw new Error('missing ordinary tests');
  // Run the longer strict parity lane on a fresh/cold runner before the
  // ordinary correctness population. The same timing cases and thresholds
  // remain mandatory; this avoids ordinary-suite thermal/CPU spillover.
  return [
    ...[isolated[2], isolated[0], isolated[1], isolated[3]].map((file) => ({
      name: file,
      files: [file],
    })),
    ...heavy.map((file) => ({ name: file, files: [file] })),
    ...partitionOrdinaryTestLanes(ordinary),
  ];
}

/** Coverage correctness remains instrumented; wall-clock assertions run in a
 * separate clean process. In CI, the long MA-QAOA suite has its own job and
 * the R17 wall-clock tests have the same uninstrumented per-file shard as before. */
export function buildCoverageTestPlan(files, ci) {
  const normalized = files.map((file) => file.replaceAll('\\', '/')).sort();
  checkSubspacePopulation(normalized);
  if (new Set(normalized).size !== normalized.length)
    throw new Error('duplicate coverage test file');
  if (
    !normalized.includes(solverHotpathTimingFile) ||
    !normalized.includes(benchHarnessTimingFile) ||
    !normalized.includes(marketTimingFile)
  )
    throw new Error('missing required coverage timing test');
  const long = 'tests/ma-qaoa-long.test.ts';
  if (ci && !normalized.includes(long)) throw new Error('Missing dedicated ma-QAOA long test');
  const skip = [
    solverHotpathTimingSkipPattern,
    benchHarnessTimingSkipPattern,
    marketTimingSkipPattern,
  ];
  if (ci) skip.push('A/A 效度前置 \\+ 交错 A/B 平价');
  const instrumentedFiles = normalized.filter((file) => !ci || file !== long);
  const heavy = workerHeavy.filter((file) => instrumentedFiles.includes(file));
  const ordinary = instrumentedFiles.filter((file) => !heavy.includes(file));
  const instrumentedLanes = [
    ...heavy.map((file) => ({ name: file, files: [file] })),
    ...partitionOrdinaryTestLanes(ordinary),
  ];
  if (ordinary.length === 0) throw new Error('missing ordinary coverage tests');
  return {
    uninstrumentedTimingFiles: [benchHarnessTimingFile, solverHotpathTimingFile, marketTimingFile],
    instrumentedFiles,
    instrumentedLanes,
    skipPattern: skip.join('|'),
  };
}
