import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCoverageRunManifest, summarizeCoverageRun } from './coverage-run-evidence.mjs';
import { replayCoverageRunEvidence } from './coverage-run-evidence-replay.mjs';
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
  start = JSON.stringify({ kind: 'coverage-run-manifest', ...manifest }),
  row = (x) => ({ ...x, planDigest: manifest.planDigest }),
  timing = row({
    kind: 'coverage-timing-result',
    file: 'a',
    code: 0,
    signal: null,
    spawnError: false,
  }),
  lane = (name) =>
    row({
      kind: 'coverage-lane-result',
      attempt: 1,
      name,
      code: 0,
      signal: null,
      spawnError: false,
    }),
  events = [timing, lane('a'), lane('b')],
  lines = events.map((x) => JSON.stringify(x));
test('raw coverage log requires complete plan records and terminal coverage gate evidence', () => {
  const final = JSON.stringify({
    kind: 'coverage-run-summary',
    ...summarizeCoverageRun(manifest, events, {
      attempts: 1,
      coveragePublished: true,
      coverageGateFailures: [],
    }),
  });
  assert.equal(
    replayCoverageRunEvidence([start, 'irrelevant test output', ...lines.slice(0, 1)].join('\n'))
      .status,
    'incomplete-evidence',
  );
  assert.equal(
    replayCoverageRunEvidence([start, ...lines].join('\n')).status,
    'incomplete-evidence',
  );
  assert.equal(
    replayCoverageRunEvidence([start, ...lines, final].join('\n')).status,
    'verified-complete-success',
  );
  assert.equal(
    replayCoverageRunEvidence([start, ...lines.slice(0, -1), final].join('\n')).status,
    'invalid-evidence',
  );
});
