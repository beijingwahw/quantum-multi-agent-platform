/** Timing assertions must run without concurrent application suites. */
export const solverHotpathTimingFile = 'tests/bench/solver-hotpath-bench.test.ts';
// Only the two wall-clock assertions; numerical equality remains instrumented.
export const solverHotpathTimingSkipPattern =
  'A/A 控制：同一实现双臂无判差|A/B：索引实现（B）显著快于迭代器基线（A）';
const isolated = [
  'tests/bench/bench-harness.test.ts',
  solverHotpathTimingFile,
  'tests/r17a-min-cost-flow-potentials-parity.test.ts',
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
  return [
    { name: 'ordinary', files: ordinary },
    ...isolated.map((file) => ({ name: file, files: [file] })),
  ];
}

/** Coverage correctness remains instrumented; wall-clock assertions run in a
 * separate clean process. In CI, the long MA-QAOA suite has its own job and
 * the R17 wall-clock tests have the same uninstrumented per-file shard as before. */
export function buildCoverageTestPlan(files, ci) {
  const normalized = files.map((file) => file.replaceAll('\\', '/')).sort();
  if (new Set(normalized).size !== normalized.length)
    throw new Error('duplicate coverage test file');
  if (!normalized.includes(solverHotpathTimingFile))
    throw new Error('missing required solver hotpath timing test');
  const long = 'tests/ma-qaoa-long.test.ts';
  if (ci && !normalized.includes(long)) throw new Error('Missing dedicated ma-QAOA long test');
  const skip = [solverHotpathTimingSkipPattern];
  if (ci) skip.push('A/A 效度前置 \\+ 交错 A/B 平价');
  return {
    uninstrumentedTimingFiles: [solverHotpathTimingFile],
    instrumentedFiles: normalized.filter((file) => !ci || file !== long),
    skipPattern: skip.join('|'),
  };
}
