import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdProjectedTargetError } from '../src/research/czzd-projected-target-error-certificate.js';
const approximation = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
test('verified exact modular projection charges exact directed displacement to the declared original target uncertainty', () => {
  const r = {
    projection: { approximation, fractionalGridBits: 12, maxRationalBits: 4096 },
    maxReferenceTransitions: 1_000_000,
    maxProjectionTransitions: 20_000,
    externalOriginalTargetOperatorErrorUpper: { numerator: '1', denominator: '16' },
    precisionBits: 4,
    roundingBits: 12,
  };
  const p = certifyCzzdProjectedTargetError(r);
  assert.equal(p.status, 'projected-target-error-not-admitted');
  assert.equal(p.certificate?.externalOriginalTargetDistanceEstablished, false);
  assert.ok(BigInt(p.certificate?.roundingGridNumerator ?? '0') > 0n);
});
