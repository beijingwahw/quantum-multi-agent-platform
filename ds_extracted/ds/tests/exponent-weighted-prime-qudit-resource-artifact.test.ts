import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileExponentWeightedPrimeQuditResourceArtifact } from '../src/core/qpu/exponent-weighted-prime-qudit-resource-artifact.js';
import { verifyExponentWeightedPrimeQuditResourceArtifact } from '../src/core/qpu/exponent-weighted-prime-qudit-resource-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('verified weighted qudit single-round resource artifact admits exact small declared code, not a fabricated sublogarithmic exponent', () => {
  const code = {
    prime: 7,
    rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
    exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
    punctures: [0],
  };
  const r = {
    distribution: {
      code,
      siteWeights: Array.from({ length: 6 }, () => [2, 1, 0, 0, 0, 0, 0]),
      maxStates: 49,
      maxTransitions: 1000,
      maxIntegerBits: 256,
    },
    distance: { cutoff: 2, maxSupportChecks: 100, maxEliminationWork: 100000 },
    minimumZDistance: 2,
    minimumAcceptance: f(0),
    maximumConditionalAverageLogicalError: f(1),
    maximumExpectedRawStatesPerOutput: f(1000),
    maximumInputTypeClasses: 2,
    requireSublogarithmicExponent: false,
    maxResourceIntegerBits: 512,
  };
  const e = compileExponentWeightedPrimeQuditResourceArtifact(r);
  assert.equal(e.certificate?.admitted, true);
  assert.equal(e.certificate?.metrics.sublogarithmicExponentEstablished, false);
  assert.equal(verifyExponentWeightedPrimeQuditResourceArtifact(r, e).certificate?.admitted, true);
  for (const q of [
    { ...r, requireSublogarithmicExponent: true },
    { ...r, maximumInputTypeClasses: 1 },
    { ...r, maximumExpectedRawStatesPerOutput: f(1) },
  ]) {
    const rejected = compileExponentWeightedPrimeQuditResourceArtifact(q);
    assert.equal(rejected.certificate?.admitted, false);
    assert.equal(
      verifyExponentWeightedPrimeQuditResourceArtifact(q, rejected).certificate?.admitted,
      false,
    );
    assert.equal(verifyExponentWeightedPrimeQuditResourceArtifact(q, e).status, 'proof-mismatch');
  }
});
