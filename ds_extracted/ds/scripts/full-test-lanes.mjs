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
const isolated = [
  benchHarnessTimingFile,
  solverHotpathTimingFile,
  'tests/r17a-min-cost-flow-potentials-parity.test.ts',
  marketTimingFile,
];

/** Every discovered test appears exactly once; missing timing fixtures fail. */
export function buildFullTestLanes(files) {
  const normalized = files.map((file) => file.replaceAll('\\', '/')).sort();
  if (new Set(normalized).size !== normalized.length) throw new Error('duplicate test file');
  if (isolated.some((file) => !normalized.includes(file))) {
    throw new Error('missing required isolated timing suite');
  }
  const ordinary = normalized.filter((file) => !isolated.includes(file));
  if (ordinary.length === 0) throw new Error('missing ordinary tests');
  // Run the longer strict parity lane on a fresh/cold runner before the
  // ordinary correctness population. The same timing cases and thresholds
  // remain mandatory; this avoids ordinary-suite thermal/CPU spillover.
  return [
    ...[isolated[2], isolated[0], isolated[1], isolated[3]].map((file) => ({
      name: file,
      files: [file],
    })),
    { name: 'ordinary', files: ordinary },
  ];
}

/** Coverage correctness remains instrumented; wall-clock assertions run in a
 * separate clean process. In CI, the long MA-QAOA suite has its own job and
 * the R17 wall-clock tests have the same uninstrumented per-file shard as before. */
export function buildCoverageTestPlan(files, ci) {
  const normalized = files.map((file) => file.replaceAll('\\', '/')).sort();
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
  return {
    uninstrumentedTimingFiles: [benchHarnessTimingFile, solverHotpathTimingFile, marketTimingFile],
    instrumentedFiles: normalized.filter((file) => !ci || file !== long),
    skipPattern: skip.join('|'),
  };
}
