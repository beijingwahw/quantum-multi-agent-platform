import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyGroverAmplitudeConfidence as estimate,
  type GroverAmplitudeConfidenceRequest,
} from '../src/research/grover-amplitude-confidence.js';
const fixture: GroverAmplitudeConfidenceRequest = {
  contextId: 'fixed-alias',
  programDigest: 'fixture',
  evidenceOrigin: 'synthetic',
  records: [{ depth: 1, shots: 1000000, successes: 1000000 }],
  confidenceBits: 6,
  resolutionBits: 10,
  maxCellDepthEvaluations: 10000,
  maxOracleQueries: 10000000,
  processors: 4,
};
const numeric = (x: { lowerNumerator: string; upperNumerator: string; denominator: string }) => [
  Number(x.lowerNumerator) / Number(x.denominator),
  Number(x.upperNumerator) / Number(x.denominator),
];
const contains = (
  x: { lowerNumerator: string; upperNumerator: string; denominator: string },
  v: number,
) => {
  const [lo, hi] = numeric(x);
  return lo! <= v && v <= hi!;
};
test('one amplified Grover depth aliases distinct amplitudes; depth-zero counts disambiguate', () => {
  const a = estimate(fixture);
  assert.equal(a.status, 'complete');
  assert.equal(a.intervals.length, 2);
  assert.ok(a.intervals.some((x) => contains(x.amplitude, 0.5)));
  assert.ok(a.intervals.some((x) => contains(x.amplitude, 1)));
  const b = estimate({
    ...fixture,
    records: [
      ...fixture.records,
      { depth: 0, shots: 1000000, successes: 250000 },
      { depth: 2, shots: 1000000, successes: 250000 },
    ],
  });
  assert.equal(b.intervals.length, 1);
  assert.ok(contains(b.intervals[0]!.amplitude, 0.5));
  assert.ok(!contains(b.intervals[0]!.amplitude, 1));
  assert.equal(b.resources.paperQueryCount, '4000000');
  assert.equal(b.resources.preparationAndInverseCalls, '9000000');
  assert.equal(b.resources.parallelQueryLowerBound, '1000000');
});
test('work exhaustion retains unresolved cells rather than certifying a false narrow estimate', () => {
  const r = estimate({ ...fixture, maxCellDepthEvaluations: 1 });
  assert.equal(r.status, 'budget-exceeded');
  assert.equal(r.intervals.length, 1);
  assert.deepEqual(numeric(r.intervals[0]!.amplitude), [0, 1]);
  assert.throws(() => estimate({ ...fixture, maxOracleQueries: 10 }), /query budget/);
});
test('inconsistent fixed bands and malformed or duplicate counts remain explicit', () => {
  const r = estimate({
    ...fixture,
    records: [
      { depth: 0, shots: 1000000, successes: 0 },
      { depth: 1, shots: 1000000, successes: 1000000 },
    ],
  });
  assert.equal(r.status, 'inconsistent');
  assert.deepEqual(r.intervals, []);
  assert.throws(
    () => estimate({ ...fixture, records: [fixture.records[0]!, fixture.records[0]!] }),
    /Duplicate/,
  );
});
test('independent direct grid likelihood controls never prune compatible interior points', () => {
  let state = 14697;
  for (let j = 0; j < 20; j++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const t = (1 + ((state >>> 16) % 254)) / 256;
    const records = [0, 1, 3].map((depth) => ({
      depth,
      shots: 10000,
      successes: Math.round(10000 * Math.sin(((2 * depth + 1) * Math.PI * t) / 2) ** 2),
    }));
    const r = estimate({ ...fixture, records, resolutionBits: 8, maxCellDepthEvaluations: 12000 });
    assert.equal(r.status, 'complete');
    for (let i = 0; i <= 256; i++) {
      const x = i / 256;
      const compatible = r.observationBands.every((b) => {
        const p = Math.sin(((2 * b.depth + 1) * Math.PI * x) / 2) ** 2;
        const [lo, hi] = numeric(b);
        return p > lo! + 1e-12 && p < hi! - 1e-12;
      });
      if (compatible) assert.ok(r.intervals.some((c) => contains(c.twiceThetaOverPi, x)));
    }
  }
});
