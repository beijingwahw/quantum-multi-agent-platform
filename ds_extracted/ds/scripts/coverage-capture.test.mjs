import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureNativeCoverage, runCoverageTestLanes } from './coverage-capture.mjs';
import { NativeCoverageArtifactError } from './coverage-report.mjs';

test('a successful test lane with an incomplete raw artifact retries the whole identical lane from scratch', async () => {
  const calls = [];
  const result = await captureNativeCoverage({
    resetRaw: (a) => calls.push('reset' + a),
    runTests: (a) => {
      calls.push('run' + a);
      return { status: 0 };
    },
    readCoverage: (a) => {
      calls.push('read' + a);
      if (a === 1) throw new NativeCoverageArtifactError('empty report');
      return 'complete second population';
    },
    onRetry: () => calls.push('retry'),
  });
  assert.deepEqual(calls, ['reset1', 'run1', 'read1', 'retry', 'reset2', 'run2', 'read2']);
  assert.deepEqual(result, { status: 0, coverage: 'complete second population', attempts: 2 });
});
test('failing tests, persistent artifacts and unrelated conversion errors do not become successful coverage', async () => {
  let count = 0;
  const failed = await captureNativeCoverage({
    resetRaw: () => {},
    runTests: () => {
      count++;
      return { status: 1 };
    },
    readCoverage: () => assert.fail('failed tests must not publish'),
  });
  assert.deepEqual(failed, { status: 1, coverage: null, attempts: 1 });
  assert.equal(count, 1);
  count = 0;
  await assert.rejects(
    captureNativeCoverage({
      resetRaw: () => {},
      runTests: () => {
        count++;
        return { status: 0 };
      },
      readCoverage: () => {
        throw new NativeCoverageArtifactError('still malformed');
      },
    }),
    /still malformed/,
  );
  assert.equal(count, 2);
  count = 0;
  await assert.rejects(
    captureNativeCoverage({
      resetRaw: () => {},
      runTests: () => {
        count++;
        return { status: 0 };
      },
      readCoverage: () => {
        throw new Error('invalid source remap');
      },
    }),
    /invalid source remap/,
  );
  assert.equal(count, 1);
});

test('instrumented worker lanes run once in order, and a failed lane fails the coverage attempt', () => {
  const lanes = [
    { name: 'worker', files: ['tests/worker.test.ts'] },
    { name: 'ordinary', files: ['tests/core.test.ts'] },
  ];
  const seen = [];
  assert.equal(
    runCoverageTestLanes(lanes, (lane) => {
      seen.push(lane.name);
      return { status: 0 };
    }).status,
    0,
  );
  assert.deepEqual(seen, ['worker', 'ordinary']);
  const stopped = [];
  assert.equal(
    runCoverageTestLanes(lanes, (lane) => {
      stopped.push(lane.name);
      return { status: 3 };
    }).status,
    3,
  );
  assert.deepEqual(stopped, ['worker']);
  assert.throws(
    () => runCoverageTestLanes([...lanes, lanes[0]], () => ({ status: 0 })),
    /Duplicate/,
  );
  assert.throws(() => runCoverageTestLanes([], () => ({ status: 0 })), /empty/);
});
