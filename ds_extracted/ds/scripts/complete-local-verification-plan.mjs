/** Local counterpart to the existing package CI test scope. The ordinary
 * correctness shard excludes ma-qaoa because its regular test is covered
 * natively and its long correctness case has a dedicated uninstrumented run.
 * This is not evidence of another OS, Node version, security job or hardware. */
export function buildCompleteLocalVerificationPlan(concurrency = 2) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4)
    throw new RangeError('local shard concurrency must be 1..4');
  return [
    { id: 'static', kind: 'npm', args: ['run', 'verify:static'], env: {}, timeoutMs: 900000 },
    {
      id: 'dist-smoke',
      kind: 'node',
      args: [
        '-e',
        "import('./dist/index.js').then(m => { if(typeof m.QuantumMultiAgentPlatform !== 'function' || typeof m.QuantumScheduler !== 'function') throw new Error('dist smoke failed'); console.log('dist smoke OK'); })",
      ],
      env: {},
      timeoutMs: 120000,
    },
    { id: 'coverage', kind: 'npm', args: ['run', 'coverage:ci'], env: {}, timeoutMs: 2100000 },
    {
      id: 'coverage-evidence',
      kind: 'evidence',
      evidenceKind: 'coverage',
      sourceId: 'coverage',
      env: {},
      timeoutMs: 120000,
    },
    {
      id: 'correctness-shards',
      kind: 'npm',
      args: ['run', 'test:shards'],
      env: { TEST_SHARD_EXCLUDE_PATTERN: 'ma-qaoa', TEST_SHARD_CONCURRENCY: String(concurrency) },
      timeoutMs: 2100000,
    },
    {
      id: 'shard-evidence',
      kind: 'evidence',
      evidenceKind: 'shards',
      sourceId: 'correctness-shards',
      env: {},
      timeoutMs: 120000,
    },
    {
      id: 'ma-qaoa-long',
      kind: 'node',
      args: ['--import', 'tsx', '--test', 'tests/ma-qaoa-long.test.ts'],
      env: {},
      timeoutMs: 900000,
    },
  ];
}
export function verificationEnvironment(base, explicit) {
  const clean = { ...base };
  for (const key of [
    'TEST_SHARD_PATTERN',
    'TEST_SHARD_FILE_PATTERN',
    'TEST_SHARD_EXCLUDE_PATTERN',
    'TEST_SHARD_TIMEOUT_MS',
    'TEST_SHARD_CONCURRENCY',
    'NODE_V8_COVERAGE',
    'QMA_COVERAGE_LANE_CHECKPOINT_DIR',
    'QMA_COVERAGE_EXPECTED_COMMIT',
  ])
    delete clean[key];
  return { ...clean, ...explicit };
}
