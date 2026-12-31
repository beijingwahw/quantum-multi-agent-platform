import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyParityHamiltonian,
  evaluateParityShotEvidence,
  simulateParityLrQaoa,
  rankParityBenchmark,
  scheduleParityAncillaBatches,
  verifyParityAncillaBatches,
  type ParityAncillaScheduleRequest,
  planParityRankingShots,
  parityLrQaoaProtocolDigest,
  type ParityHamiltonianRequest,
} from '../src/research/parity-hamiltonian-benchmark.js';
const q: ParityHamiltonianRequest = {
  contextId: 'triangle',
  qubits: 3,
  terms: [
    { id: 'a', support: '110', coefficient: 1 },
    { id: 'b', support: '011', coefficient: 1 },
    { id: 'c', support: '101', coefficient: 1 },
  ],
};
test('dependent frustrated triangle has exact random ratio 3/4, not 1/2', () => {
  const r = certifyParityHamiltonian(q);
  assert.equal(r.rank, 2);
  assert.equal(r.syndromeCount, '4');
  assert.equal(r.energyMin, -1);
  assert.equal(r.energyMax, 3);
  assert.equal(r.uniformApproximationRatio, 0.75);
  assert.equal(r.uniformSuccessProbability, 0.75);
  assert.equal(r.uniformEnergyVarianceNumerator, '3');
  const artifact = {
    modelDigest: r.modelDigest,
    basis: 'Z' as const,
    evidenceOrigin: 'synthetic' as const,
    outcomes: [{ bits: r.minBits!, count: 100 }],
  };
  const shot = evaluateParityShotEvidence(q, artifact, 0.05, 1);
  assert.equal(shot.approximationRatio, 1);
  assert.equal(shot.overlap, 1);
  assert.equal(shot.uniformRatio, 0.75);
  assert.equal(shot.shots, 100);
  const random = evaluateParityShotEvidence(
    q,
    {
      ...artifact,
      outcomes: [
        { bits: r.minBits!, count: 75 },
        { bits: r.maxBits!, count: 25 },
      ],
    },
    0.05,
    1,
  );
  assert.equal(random.overlap, 0);
  assert.equal(evaluateParityShotEvidence(q, artifact, 0.05, 0.75).overlap, null);
  assert.throws(
    () => evaluateParityShotEvidence(q, { ...artifact, modelDigest: 'other' }),
    /context/,
  );
});
test('duplicate rows and constant energy preserve exact uniform variance and flat references', () => {
  const p: ParityHamiltonianRequest = {
    contextId: 'duplicates',
    qubits: 2,
    terms: [
      { id: 'a', support: '10', coefficient: 2 },
      { id: 'b', support: '10', coefficient: 3 },
      { id: 'c', support: '00', coefficient: -7 },
    ],
  };
  const r = certifyParityHamiltonian(p);
  assert.equal(r.uniformEnergyMean, -7);
  assert.equal(r.uniformEnergyVarianceNumerator, '25');
  assert.equal(r.energyMin, -12);
  assert.equal(r.energyMax, -2);
  assert.equal(r.uniformApproximationRatio, 0.5);
  const flat = certifyParityHamiltonian({
    ...p,
    terms: [p.terms[0]!, { ...p.terms[1]!, coefficient: -2 }, p.terms[2]!],
  });
  assert.equal(flat.energyMin, -7);
  assert.equal(flat.energyMax, -7);
  assert.equal(flat.uniformApproximationRatio, null);
  assert.equal(flat.uniformSuccessProbability, 1);
  const budget = certifyParityHamiltonian({ ...q, maxSyndromes: 1 });
  assert.equal(budget.status, 'budget-exhausted');
  assert.equal(budget.energyMin, null);
  assert.equal(budget.uniformEnergyMean, 0);
});
function energy(q: ParityHamiltonianRequest, bits: string) {
  return q.terms.reduce(
    (e, t) =>
      e +
      ([...t.support].filter((x, i) => x === '1' && bits[i] === '1').length % 2
        ? -t.coefficient
        : t.coefficient),
    0,
  );
}
test('50 seeded dependent signed check models agree with independent data-bit exhaustive energy moments', () => {
  let seed = 4242;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let k = 0; k < 50; k++) {
    const n = 1 + rng(6),
      p: ParityHamiltonianRequest = {
        contextId: 'seed-' + k,
        qubits: n,
        terms: Array.from({ length: 1 + rng(12) }, (_, i) => ({
          id: String(i),
          support: Array.from({ length: n }, () => String(rng(2))).join(''),
          coefficient: rng(7) - 3 || 1,
        })),
      };
    const r = certifyParityHamiltonian(p),
      energies = Array.from({ length: 2 ** n }, (_, state) =>
        energy(p, Array.from({ length: n }, (_, i) => String((state >> i) & 1)).join('')),
      );
    const min = Math.min(...energies),
      max = Math.max(...energies),
      mean = energies.reduce((a, b) => a + b, 0) / energies.length,
      variance = energies.reduce((a, b) => a + (b - mean) ** 2, 0) / energies.length;
    assert.equal(r.energyMin, min);
    assert.equal(r.energyMax, max);
    assert.equal(r.uniformEnergyMean, mean);
    assert.equal(Number(r.uniformEnergyVarianceNumerator), variance);
    assert.equal(
      r.uniformSuccessProbability,
      energies.filter((e) => e === min).length / energies.length,
    );
    assert.equal(energy(p, r.minBits!), min);
    assert.equal(energy(p, r.maxBits!), max);
  }
});
test('rejects malformed support, negative counts, duplicate histogram rows and coefficient overflow', () => {
  assert.throws(
    () =>
      certifyParityHamiltonian({ ...q, terms: [{ id: 'bad', support: 'x00', coefficient: 1 }] }),
    /bitstring/,
  );
  assert.throws(
    () =>
      certifyParityHamiltonian({
        ...q,
        terms: [{ id: 'bad', support: '100', coefficient: Number.MAX_SAFE_INTEGER }],
      }),
    /safe integer/,
  );
  const ref = certifyParityHamiltonian(q),
    a = {
      modelDigest: ref.modelDigest,
      basis: 'X' as const,
      evidenceOrigin: 'simulated' as const,
      outcomes: [{ bits: '000', count: -1 }],
    };
  assert.throws(() => evaluateParityShotEvidence(q, a), /histogram/);
  assert.throws(
    () =>
      evaluateParityShotEvidence(q, {
        ...a,
        outcomes: [
          { bits: '000', count: 1 },
          { bits: '000', count: 2 },
        ],
      }),
    /duplicate/,
  );
});

test('linear ramp direct and explicit MCM branches match over signed multibody models', () => {
  const model: ParityHamiltonianRequest = {
    ...q,
    terms: [
      ...q.terms,
      { id: 'd', support: '111', coefficient: -2 },
      { id: 'cst', support: '000', coefficient: 3 },
    ],
  };
  const options = { model, layers: 3, deltaGamma: 0.38, deltaBeta: 0.62 };
  const direct = simulateParityLrQaoa({ ...options, costImplementation: 'direct' });
  const mcm = simulateParityLrQaoa({ ...options, costImplementation: 'mcm' });
  assert.deepEqual(direct.gammas, [0.38 * (1 / 3), 0.38 * (2 / 3), 0.38]);
  assert.deepEqual(direct.betas, [0.62, 0.62 * (2 / 3), 0.62 * (1 / 3)]);
  for (let i = 0; i < direct.probabilities.length; i++)
    assert.ok(Math.abs(direct.probabilities[i]! - mcm.probabilities[i]!) < 1e-12);
  assert.equal(direct.protocolDigest, mcm.protocolDigest);
  assert.notEqual(direct.protocolDigest, parityLrQaoaProtocolDigest(model, 3, 0.38, 0.62, -1, 'X'));
  assert.ok(Math.abs(direct.meanEnergy - mcm.meanEnergy) < 1e-11);
  assert.ok(mcm.maxBranchDifference < 1e-12);
  assert.ok(mcm.maxBranchProbabilityDeviation < 1e-12);
  assert.equal(direct.directTwoQubitGates, 30);
  assert.equal(mcm.mcmTwoQubitGates, 27);
  assert.equal(mcm.mcmMeasurements, 12);
});
test('single spin matches analytic expectation and resource counts, budget and nonfinite angles fail closed', () => {
  const model: ParityHamiltonianRequest = {
    contextId: 'one',
    qubits: 1,
    terms: [{ id: 'z', support: '1', coefficient: 1 }],
  };
  const gamma = 0.23,
    beta = 0.41;
  const r = simulateParityLrQaoa({
    model,
    layers: 1,
    deltaGamma: gamma,
    deltaBeta: beta,
    costImplementation: 'mcm',
  });
  assert.ok(Math.abs(r.meanEnergy + Math.sin(2 * gamma) * Math.sin(2 * beta)) < 1e-12);
  assert.equal(r.directTwoQubitGates, 0);
  assert.equal(r.mcmTwoQubitGates, 1);
  assert.throws(
    () =>
      simulateParityLrQaoa({
        model,
        layers: 1,
        deltaGamma: gamma,
        deltaBeta: beta,
        costImplementation: 'direct',
        maxWork: 1,
      }),
    /budget/,
  );
  assert.throws(
    () =>
      simulateParityLrQaoa({
        model,
        layers: 1,
        deltaGamma: NaN,
        deltaBeta: beta,
        costImplementation: 'direct',
      }),
    /Invalid/,
  );
});

test('matched device-ranking evidence uses simultaneous whole-shot bounds and rejects mismatched budgets', () => {
  const r = certifyParityHamiltonian(q),
    common = {
      modelDigest: r.modelDigest,
      protocolDigest: 'ramp-p2',
      basis: 'Z' as const,
      evidenceOrigin: 'synthetic' as const,
    };
  const a = { ...common, executionId: 'reference', outcomes: [{ bits: r.maxBits!, count: 1000 }] },
    b = { ...common, executionId: 'candidate', outcomes: [{ bits: r.minBits!, count: 1000 }] };
  const result = rankParityBenchmark(q, a, b);
  assert.equal(result.status, 'candidate-higher');
  assert.equal(result.difference, 1);
  assert.ok(result.differenceInterval![0] > 0);
  assert.equal(result.confidence, 0.95);
  const equal = rankParityBenchmark(q, a, { ...a, executionId: 'other' });
  assert.equal(equal.status, 'inconclusive');
  assert.ok(equal.differenceInterval![0] <= 0 && equal.differenceInterval![1] >= 0);
  assert.throws(() => rankParityBenchmark(q, a, { ...b, protocolDigest: 'other' }), /provenance/);
  assert.throws(
    () => rankParityBenchmark(q, a, { ...b, outcomes: [{ bits: r.minBits!, count: 999 }] }),
    /equal shot/,
  );
  const shotCount = planParityRankingShots(0.1, 0.05)!;
  assert.ok(2 * Math.sqrt(Math.log(4 / 0.05) / (2 * shotCount)) <= 0.1);
  assert.equal(planParityRankingShots(Number.MIN_VALUE), null);
});

test('24 seeded signed parity models preserve the complete direct/MCM output distribution', () => {
  let seed = 6152;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let trial = 0; trial < 24; trial++) {
    const n = 1 + rng(4),
      model: ParityHamiltonianRequest = {
        contextId: 'mcm-' + trial,
        qubits: n,
        terms: Array.from({ length: 1 + rng(6) }, (_, i) => ({
          id: String(i),
          support: Array.from({ length: n }, () => String(rng(2))).join(''),
          coefficient: rng(7) - 3 || 1,
        })),
      };
    const options = {
      model,
      layers: 1 + rng(3),
      deltaGamma: (rng(20) - 10) / 21,
      deltaBeta: (rng(20) - 10) / 21,
    };
    const a = simulateParityLrQaoa({ ...options, costImplementation: 'direct' }),
      b = simulateParityLrQaoa({ ...options, costImplementation: 'mcm' });
    assert.equal(a.protocolDigest, b.protocolDigest);
    for (let i = 0; i < a.probabilities.length; i++)
      assert.ok(Math.abs(a.probabilities[i]! - b.probabilities[i]!) < 1e-12);
    assert.ok(Math.abs(a.meanEnergy - b.meanEnergy) < 1e-10);
    assert.ok(b.maxBranchProbabilityDeviation < 1e-12);
  }
});

test('ancilla scheduling honors data collisions, capacity, timing and ignores constants', () => {
  const model: ParityHamiltonianRequest = {
    ...q,
    terms: [...q.terms, { id: 'd', support: '000', coefficient: 1 }],
  };
  const angular: ParityAncillaScheduleRequest = {
    model,
    ancillas: 2,
    cnotCycleTicks: 1,
    measurementResetTicks: 2,
    feedForwardTicks: 1,
  };
  const r = scheduleParityAncillaBatches(angular);
  assert.equal(r.batches.length, 3);
  assert.equal(r.makespanTicks, 15);
  assert.equal(r.batchCountProvedOptimal, true);
  assert.equal(r.batchLowerBound, 2);
  assert.equal(r.proof, 'exhaustive');
  const bounded = scheduleParityAncillaBatches({ ...angular, maxExactTransitions: 0 });
  assert.equal(bounded.batchCountProvedOptimal, false);
  assert.equal(bounded.proof, 'unproved');
  assert.equal(bounded.batches.length, 3);
  assert.equal(verifyParityAncillaBatches(angular, r.batches), true);
  assert.equal(
    verifyParityAncillaBatches(angular, [
      { termIds: ['a', 'b'], cnotRounds: 2, startTick: 0, endTick: 5 },
      { termIds: ['c'], cnotRounds: 2, startTick: 5, endTick: 10 },
    ]),
    false,
  );
  const flat = scheduleParityAncillaBatches({
    ...angular,
    model: { ...model, terms: [model.terms[3]!] },
  });
  assert.equal(flat.batches.length, 0);
  assert.equal(flat.makespanTicks, 0);
});
test('60 seeded small ancilla schedules agree with independent all-subset DP', () => {
  let seed = 781;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let k = 0; k < 60; k++) {
    const n = 3 + rng(3),
      m = 3 + rng(5),
      model: ParityHamiltonianRequest = {
        contextId: 'ancilla-' + k,
        qubits: n,
        terms: Array.from({ length: m }, (_, i) => {
          let support = Array.from({ length: n }, () => String(rng(2))).join('');
          if (!support.includes('1')) support = '1' + support.slice(1);
          return { id: String(i), support, coefficient: 1 };
        }),
      };
    const angular: ParityAncillaScheduleRequest = {
      model,
      ancillas: 1 + rng(3),
      cnotCycleTicks: 1,
      measurementResetTicks: 1,
      feedForwardTicks: 0,
    };
    const dp = new Array<number>(1 << m).fill(Infinity);
    dp[0] = 0;
    for (let mask = 1; mask < 1 << m; mask++)
      for (let subset = mask; subset > 0; subset = (subset - 1) & mask) {
        const ids = Array.from({ length: m }, (_, i) => i).filter((i) => subset & (1 << i));
        if (
          ids.length > angular.ancillas ||
          Array.from(
            { length: n },
            (_, i) => ids.filter((j) => model.terms[j]!.support[i] === '1').length,
          ).some((c) => c > 1)
        )
          continue;
        dp[mask] = Math.min(dp[mask]!, dp[mask & ~subset]! + 1);
      }
    const r = scheduleParityAncillaBatches(angular);
    assert.equal(r.batches.length, dp[(1 << m) - 1]);
    assert.equal(r.batchCountProvedOptimal, true);
    assert.ok(verifyParityAncillaBatches(angular, r.batches));
  }
});
