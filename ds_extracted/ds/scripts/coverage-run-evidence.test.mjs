import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCoverageRunManifest, summarizeCoverageRun } from './coverage-run-evidence.mjs';
const manifest = makeCoverageRunManifest(
    {
      uninstrumentedTimingFiles: ['a'],
      instrumentedFiles: ['a', 'b'],
      instrumentedLanes: [
        { name: 'a', files: ['a'] },
        { name: 'b', files: ['b'] },
      ],
      skipPattern: 'timing',
    },
    true,
  ),
  row = (x) => ({ ...x, planDigest: manifest.planDigest }),
  timing = row({
    kind: 'coverage-timing-result',
    file: 'a',
    code: 0,
    signal: null,
    spawnError: false,
  }),
  lane = (attempt, name, code = 0) =>
    row({ kind: 'coverage-lane-result', attempt, name, code, signal: null, spawnError: false }),
  complete = { attempts: 1, coveragePublished: true, coverageGateFailures: [] };
test('canceled coverage lanes are incomplete, failing lanes never publish, complete gates remain mandatory', () => {
  assert.equal(summarizeCoverageRun(manifest, [timing, lane(1, 'a')], null).status, 'incomplete');
  assert.throws(
    () => summarizeCoverageRun(manifest, [timing, lane(1, 'a')], complete),
    /Incomplete/,
  );
  assert.equal(
    summarizeCoverageRun(manifest, [timing, lane(1, 'a'), lane(1, 'b')], complete).status,
    'complete-success',
  );
  assert.equal(
    summarizeCoverageRun(manifest, [timing, lane(1, 'a', 1)], {
      ...complete,
      coveragePublished: false,
    }).status,
    'complete-failure',
  );
  assert.throws(
    () => summarizeCoverageRun(manifest, [timing, lane(1, 'a', 1)], complete),
    /cannot publish/,
  );
  assert.equal(
    summarizeCoverageRun(manifest, [timing, lane(1, 'a'), lane(1, 'b')], {
      ...complete,
      coverageGateFailures: ['line gate'],
    }).status,
    'complete-failure',
  );
});
test('artifact-only retry requires complete first attempt and fresh entire instrumented population', () => {
  const retry = row({ kind: 'coverage-artifact-retry', attempt: 1 });
  assert.throws(() => summarizeCoverageRun(manifest, [timing, lane(1, 'a'), retry], null), /Retry/);
  const events = [timing, lane(1, 'a'), lane(1, 'b'), retry, lane(2, 'a'), lane(2, 'b')];
  assert.equal(
    summarizeCoverageRun(manifest, events, { ...complete, attempts: 2 }).status,
    'complete-success',
  );
  assert.equal(summarizeCoverageRun(manifest, events.slice(0, -1), null).status, 'incomplete');
});
