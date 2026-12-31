import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditExactIsingGroundSampling as audit,
  auditObservedQpuGroundSamples,
  compareObservedQpuGroundSampling,
  certifyFrustratedRingGroundManifold as ring,
  auditFrustratedRingGroundSampling as ringAudit,
} from '../src/research/ising-ground-manifold-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
const s = [
  [-1, -1, 1],
  [-1, 1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [1, -1, 1],
  [-1, 1, 1],
];
const triangle = {
  fields: [0, 0, 0],
  edges: [
    { u: 0, v: 1, coupling: 1 },
    { u: 1, v: 2, coupling: 1 },
    { u: 0, v: 2, coupling: 1 },
  ],
};
test('100% ground hits and 6/6 coverage can hide severe state, defect-sector and spin-flip imbalance', () => {
  const reads = [
    { spins: s[0]!, occurrences: 90 },
    { spins: s[0]!, occurrences: 5 },
    ...s.slice(1).map((spins) => ({ spins, occurrences: 1 })),
  ];
  const x = audit({ ...triangle, reads, confidenceDelta: f(1, 20) });
  assert.deepEqual(x.groundHitAllReads, r('1'));
  assert.deepEqual(x.groundStateCoverage, r('1'));
  assert.deepEqual(x.conditionalGroundEnergyHistogramTv, r('0'));
  assert.deepEqual(x.conditionalStateTv, r('47', '60'));
  assert.deepEqual(x.spinReversalSectors?.conditionalSectorTv, r('47', '75'));
  assert.deepEqual(x.spinReversalSectors?.withinSectorSpinFlipTv, r('47', '100'));
  assert.equal(x.optimizationHitDoesNotCertifyFairSampling, true);
  assert.equal(x.populationUniformityCertified, false);
  assert.ok(x.confidence?.conditionalStateTv);
});
test('invalid raw read and excited state counts cannot be hidden by conditional diagnostics', () => {
  const reads = [
    { spins: s[0]!, occurrences: 95 },
    ...s.slice(1).map((spins) => ({ spins, occurrences: 1 })),
    { spins: [], occurrences: 10 },
    { spins: [1, 1, 1], occurrences: 2 },
  ];
  const x = audit({ ...triangle, reads });
  assert.equal(x.totalReads, 112);
  assert.equal(x.invalidReads, 10);
  assert.equal(x.excitedReads, 2);
  assert.equal(x.groundHits, 100);
  assert.deepEqual(x.groundHitAllReads, r('25', '28'));
  assert.deepEqual(x.groundHitConditionalOnValidReads, r('50', '51'));
  assert.deepEqual(x.conditionalStateTv, r('47', '60'));
  const y = audit({ ...triangle, reads: [{ spins: [1, 1, 1], occurrences: 5 }] });
  assert.equal(y.conditionalStateTv, null);
  assert.throws(() => audit({ ...triangle, reads, maxWork: 1 }), /work/);
  assert.throws(
    () => audit({ ...triangle, reads: [{ spins: [], occurrences: -1 }] }),
    /occurrence/,
  );
});
test('analytic ring family matches independent enumeration in all mod-four classes, including exact N=83 reference', () => {
  for (let n = 5; n <= 16; n++) {
    const x = ring(n),
      m = Math.floor(n / 2);
    let best = Infinity,
      keys: string[] = [];
    for (let mask = 0; mask < 2 ** n; mask++) {
      const v = Array.from({ length: n }, (_, i) => (mask & (1 << i) ? -1 : 1));
      let e = 0;
      for (let i = 0; i < n; i++) e += 2 * v[i]! * v[(i + 1) % n]!;
      for (let i = 0; i < (n % 2 === 0 ? m : n); i++)
        e += (n % 2 === 0 ? 2 : 1) * v[i]! * v[(i + m) % n]!;
      if (e < best) {
        best = e;
        keys = [];
      }
      if (e === best) keys.push(v.map((v) => (v === -1 ? '1' : '0')).join(''));
    }
    assert.deepEqual([...x.groundStateKeys].sort(), keys.sort());
    assert.equal(Number(x.groundEnergy.numerator) / Number(x.groundEnergy.denominator), best / 2);
  }
  const x = ring(83);
  assert.equal(x.groundDegeneracy, 166);
  assert.equal(x.defectSectors, 83);
  assert.deepEqual(x.groundEnergy, r('-163', '2'));
  const counts = x.groundStateKeys
    .slice(0, 164)
    .map((k) => ({ spins: Array.from(k, (c) => (c === '1' ? -1 : 1)), occurrences: 1 }));
  const y = ringAudit({ qubits: 83, reads: counts });
  assert.deepEqual(y.groundHitAllReads, r('1'));
  assert.deepEqual(y.groundStateCoverage, r('82', '83'));
  assert.ok(y.conditionalStateTv !== null);
});

test('a sparse or nonfinite spin row remains an invalid read even if the array length is correct', () => {
  const sparse = new Array<number>(3);
  sparse[0] = 1;
  sparse[2] = -1;
  const x = audit({
    ...triangle,
    reads: [
      { spins: sparse, occurrences: 5 },
      { spins: [1, NaN, -1], occurrences: 2 },
      { spins: s[0]!, occurrences: 1 },
    ],
  });
  assert.equal(x.totalReads, 8);
  assert.equal(x.invalidReads, 7);
  assert.equal(x.groundHits, 1);
  assert.equal(x.excitedReads, 0);
});

test('observed QPU histogram audit shares provenance checks, preserves broken reads and ignores provider energy claims', () => {
  const samples = {
    spins: [s[0]!, s[1]!, [1, 1, 1], []],
    energies: [99, 99, -99, -99],
    occurrences: [4, 2, 3, 1],
    solver: 'fixture',
    realHardware: false,
    executionOrigin: 'injected-transport' as const,
  };
  const x = auditObservedQpuGroundSamples({ ...triangle, samples });
  assert.equal(x.totalReads, 10);
  assert.equal(x.invalidReads, 1);
  assert.equal(x.excitedReads, 3);
  assert.equal(x.groundHits, 6);
  assert.equal(x.observedExecutionEvidence.providerReportedEnergiesUsed, false);
  assert.throws(
    () =>
      auditObservedQpuGroundSamples({ ...triangle, samples: { ...samples, realHardware: true } }),
    /provenance/,
  );
});

test('matched raw reads distinguish a higher optimization hit rate from worse conditional fairness with joint confidence', () => {
  const first = {
    spins: [...s, [1, 1, 1]],
    occurrences: [80, 80, 80, 80, 80, 80, 520],
    energies: Array(7).fill(0) as number[],
    solver: 'first',
    realHardware: false,
  };
  const second = {
    spins: s,
    occurrences: [995, 1, 1, 1, 1, 1],
    energies: Array(6).fill(0) as number[],
    solver: 'second',
    realHardware: false,
  };
  const x = compareObservedQpuGroundSampling({
    ...triangle,
    first: { id: 'A', samples: first },
    second: { id: 'B', samples: second },
    confidenceDelta: f(1, 20),
  });
  assert.equal(x.sameRawReadBudget, true);
  assert.equal(x.certifiedOptimizationImproved, true);
  assert.equal(x.certifiedConditionalFairnessWorsened, true);
  assert.equal(x.runtimeAndResourceBudgetsMatched, false);
  assert.equal(x.hardwareAdvantageClaimAllowed, false);
  const noHit = { ...first, spins: [[1, 1, 1]], energies: [0], occurrences: [1000] };
  const y = compareObservedQpuGroundSampling({
    ...triangle,
    first: { id: 'A', samples: noHit },
    second: { id: 'B', samples: second },
    confidenceDelta: f(1, 20),
  });
  assert.equal(y.conditionalStateTvDifference, null);
  assert.equal(y.certifiedConditionalFairnessWorsened, false);
});
