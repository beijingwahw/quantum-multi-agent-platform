import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFinitePassiveCoherentSingleRailObstruction } from '../src/research/finite-passive-coherent-single-rail-obstruction.js';
import { verifyFinitePassiveCoherentSingleRailObstruction } from '../src/research/finite-passive-coherent-single-rail-obstruction-replay.js';
const c = (realNumerator: number, denominator = 1, imaginaryNumerator = 0) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const vacuum = { population: c(0), coherence: c(0) },
  plus = { population: c(1, 2), coherence: c(1, 2) };
const r = {
  bits: [
    { zero: [vacuum], one: [plus] },
    { zero: [vacuum], one: [plus] },
  ],
  auxiliary: [],
  modeUnitary: [
    [c(3, 5), c(4, 5)],
    [c(-4, 5), c(3, 5)],
  ],
  signalOutputMode: 0,
  targetTruthTable: [0, 1, 1, 0] as const,
  maxTotalPhotonCutoff: 2,
  maxIntegerBits: 256,
  maxWork: 10000,
};
test('coherent raw photon number is not additive but independently evaluated centered correlation is', () => {
  const p = certifyFinitePassiveCoherentSingleRailObstruction(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.rows[3]!.outputNumberExpectation, {
    numerator: '37',
    denominator: '50',
  });
  assert.deepEqual(p.certificate.rows[3]!.outputCenteredNumber, {
    numerator: '1',
    denominator: '4',
  });
  assert.deepEqual(p.certificate.networkIndependentWorstFaceMeanTraceDistanceLowerBound, {
    numerator: '1',
    denominator: '20',
  });
  assert.equal(
    verifyFinitePassiveCoherentSingleRailObstruction(r, p, 10000).status,
    'verified-coherent-single-rail-passive-obstruction',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[3]!.outputCenteredNumber.numerator = '2';
  assert.equal(
    verifyFinitePassiveCoherentSingleRailObstruction(r, bad, 10000).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyFinitePassiveCoherentSingleRailObstruction(r, p, 1).status,
    'independent-coherent-single-rail-work-withheld',
  );
  assert.equal(
    certifyFinitePassiveCoherentSingleRailObstruction({ ...r, maxTotalPhotonCutoff: 1 }).status,
    'coherent-single-rail-cutoff-withheld',
  );
  assert.throws(
    () =>
      certifyFinitePassiveCoherentSingleRailObstruction({
        ...r,
        bits: [{ zero: [vacuum], one: [{ population: c(1, 2), coherence: c(3, 4) }] }, r.bits[1]!],
      }),
    /not positive/,
  );
});
test('complex coherent means and complex unitary verify independent full cross correlations', () => {
  const q = {
    ...r,
    bits: [r.bits[0]!, { zero: [vacuum], one: [{ population: c(1, 2), coherence: c(0, 2, 1) }] }],
    modeUnitary: [
      [c(3, 5), c(0, 5, 4)],
      [c(0, 5, 4), c(3, 5)],
    ],
  };
  const p = certifyFinitePassiveCoherentSingleRailObstruction(q);
  assert.equal(
    verifyFinitePassiveCoherentSingleRailObstruction(q, p, 10000).status,
    'verified-coherent-single-rail-passive-obstruction',
  );
});
