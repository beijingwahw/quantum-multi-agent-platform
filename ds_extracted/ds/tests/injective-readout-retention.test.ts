import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateInjectiveReadoutRetention as evaluate,
  type InjectiveReadoutRetentionRequest,
} from '../src/core/qpu/injective-readout-retention.js';
const base: InjectiveReadoutRetentionRequest = {
  contextId: 'readout',
  tasks: 2,
  agents: 2,
  originalAssignment: [0, 1],
  ineligible: [
    [false, false],
    [false, false],
  ],
  flipNumerator: 1,
  flipDenominator: 2,
  maxIntegerBits: 65536,
  maxDpStates: 10000,
  maxDpTransitions: 100000,
};
test('block-one-hot retention is not global injective capacity or original assignment retention', () => {
  const r = evaluate(base);
  assert.deepEqual(r.blockOneHotProbability, { numerator: '4', denominator: '16' });
  assert.deepEqual(r.globalLegalProbability, { numerator: '2', denominator: '16' });
  assert.deepEqual(r.originalAssignmentProbability, { numerator: '1', denominator: '16' });
  assert.deepEqual(r.collisionOrIneligibleMass, { numerator: '2', denominator: '16' });
  const m = evaluate({
    ...base,
    ineligible: [
      [false, true],
      [true, false],
    ],
  });
  assert.equal(m.globalLegalProbability?.numerator, '1');
});
test('64 and 128 agent full-eligibility certificates avoid exponential subset enumeration', () => {
  for (const n of [64, 128]) {
    const r = evaluate({
      ...base,
      tasks: n,
      agents: n,
      originalAssignment: Array.from({ length: n }, (_, i) => i),
      ineligible: Array.from({ length: n }, () => Array<boolean>(n).fill(false)),
    });
    let f = 1n;
    for (let k = 1; k <= n; k++) f *= BigInt(k);
    assert.equal(r.globalLegalProbability?.numerator, f.toString());
    assert.equal(r.globalLegalProbability?.denominator, (1n << BigInt(n * n)).toString());
    assert.equal(r.dpTransitions, 0);
  }
});
test('independent bitstring census verifies masked and complete eligibility on 36 small plans', () => {
  const count = (x: number) => {
    let s = 0;
    for (let v = x; v; v &= v - 1) s++;
    return s;
  };
  let seed = 775;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
  for (let k = 0; k < 36; k++) {
    const m = 1 + (k % 3),
      n = m + (k % 2),
      mask = Array.from({ length: m }, (_, t) =>
        Array.from({ length: n }, (_, a) => t !== a && k % 2 !== 0 && rand() % 3 === 0),
      );
    const fn = k % 3,
      fd = 5;
    const r = evaluate({
      ...base,
      tasks: m,
      agents: n,
      originalAssignment: Array.from({ length: m }, (_, i) => i),
      ineligible: mask,
      flipNumerator: fn,
      flipDenominator: fd,
    });
    const bits = m * n;
    let source = 0;
    for (let t = 0; t < m; t++) source |= 1 << (t * n + t);
    let global = 0n,
      block = 0n,
      original = 0n;
    for (let observed = 0; observed < 1 << bits; observed++) {
      const flips = count(observed ^ source),
        w = BigInt(fn) ** BigInt(flips) * BigInt(fd - fn) ** BigInt(bits - flips);
      if (observed === source) original += w;
      const choices: number[] = [];
      for (let t = 0; t < m; t++)
        for (let a = 0; a < n; a++) if (observed & (1 << (t * n + a))) choices.push(t * n + a);
      if (
        Array.from(
          { length: m },
          (_, t) => choices.filter((x) => Math.floor(x / n) === t).length,
        ).some((c) => c !== 1)
      )
        continue;
      block += w;
      if (
        new Set(choices.map((x) => x % n)).size === m &&
        choices.every((x) => !mask[Math.floor(x / n)]![x % n])
      )
        global += w;
    }
    assert.equal(r.globalLegalProbability?.numerator, global.toString());
    assert.equal(r.blockOneHotProbability.numerator, block.toString());
    assert.equal(r.originalAssignmentProbability.numerator, original.toString());
  }
});
test('masked state or transition budget exhaustion never emits global validity number', () => {
  const r = evaluate({
    ...base,
    ineligible: [
      [false, true],
      [true, false],
    ],
    maxDpTransitions: 1,
  });
  assert.equal(r.status, 'budget-exceeded');
  assert.equal(r.globalLegalProbability, null);
  assert.throws(() => evaluate({ ...base, originalAssignment: [0, 0] }), /model/);
});

test('backend prior can use exact capacity-aware retention without silently substituting the block-only upper bound', async () => {
  const { NoiseAwareBackendSelector, noiseAwareInjectivePrior, noiseAwarePrior } =
    await import('../src/core/qpu/noise-aware-backend-selector.js');
  const global = noiseAwareInjectivePrior(base, 8);
  assert.equal(global.alpha, 2);
  assert.equal(global.beta, 8);
  assert.equal(noiseAwarePrior(2, 2, 0.5, 8).alpha, 3);
  const selector = new NoiseAwareBackendSelector([
    { name: 'global', injectiveReadout: base, priorStrength: 8 },
  ]);
  const posterior = selector.posteriorOf('global');
  assert.equal(posterior.priorEvidence?.kind, 'injective-readout-model');
  assert.equal(posterior.trials, 0);
  assert.equal(posterior.alpha, 2);
  assert.throws(
    () =>
      new NoiseAwareBackendSelector([
        {
          name: 'bad',
          injectiveReadout: {
            ...base,
            ineligible: [
              [false, true],
              [true, false],
            ],
            maxDpTransitions: 1,
          },
          priorStrength: 8,
        },
      ]),
    /Incomplete/,
  );
  assert.throws(
    () => new NoiseAwareBackendSelector([{ name: 'bad', injectiveReadout: base, flipProb: 0.5 }]),
    /not both/,
  );
});
