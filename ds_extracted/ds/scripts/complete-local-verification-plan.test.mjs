import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCompleteLocalVerificationPlan,
  verificationEnvironment,
} from './complete-local-verification-plan.mjs';
test('local complete plan preserves selected correctness and separate required long gate', () => {
  const plan = buildCompleteLocalVerificationPlan(4);
  assert.deepEqual(
    plan.map((x) => x.id),
    [
      'static',
      'dist-smoke',
      'coverage',
      'coverage-evidence',
      'correctness-shards',
      'shard-evidence',
      'ma-qaoa-long',
    ],
  );
  assert.deepEqual(plan[4].env, {
    TEST_SHARD_EXCLUDE_PATTERN: 'ma-qaoa',
    TEST_SHARD_CONCURRENCY: '4',
  });
  assert.deepEqual(plan.at(-1).args, ['--import', 'tsx', '--test', 'tests/ma-qaoa-long.test.ts']);
  assert.equal(plan.at(-1).timeoutMs, 900000);
  assert.throws(() => buildCompleteLocalVerificationPlan(12));
});
test('local plan cannot inherit hidden test filters or coverage directories', () => {
  const env = verificationEnvironment(
    {
      PATH: 'path',
      TEST_SHARD_PATTERN: 'foo',
      TEST_SHARD_EXCLUDE_PATTERN: 'all',
      TEST_SHARD_TIMEOUT_MS: '1',
      NODE_V8_COVERAGE: 'x',
    },
    { TEST_SHARD_EXCLUDE_PATTERN: 'ma-qaoa' },
  );
  assert.deepEqual(env, { PATH: 'path', TEST_SHARD_EXCLUDE_PATTERN: 'ma-qaoa' });
});
