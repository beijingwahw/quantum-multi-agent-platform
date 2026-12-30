import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdProjectedTargetError } from '../src/research/czzd-projected-target-error-certificate.js';
import { verifyCzzdProjectedTargetError } from '../src/research/czzd-projected-target-error-replay.js';
const approximation = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
test('independent projected target error replay verifies exact projection and adjacent directed grid-root inequalities', () => {
  const r = {
      projection: { approximation, fractionalGridBits: 8, maxRationalBits: 4096 },
      maxReferenceTransitions: 1_000_000,
      maxProjectionTransitions: 20_000,
      externalOriginalTargetOperatorErrorUpper: { numerator: '1', denominator: '16' },
      precisionBits: 4,
      roundingBits: 10,
    },
    p = certifyCzzdProjectedTargetError(r);
  assert.equal(
    verifyCzzdProjectedTargetError(r, p).status,
    'verified-conditional-projected-target-error',
  );
  const forged = structuredClone(p);
  if (!forged.certificate) throw new Error('missing proof');
  forged.certificate.roundingGridNumerator = '0';
  assert.equal(verifyCzzdProjectedTargetError(r, forged).status, 'proof-mismatch');
});
