import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSingleShotConditionalExactEnvelope } from '../src/research/single-shot-conditional-exact-envelope.js';
const r = {
  qubits: 4,
  conservativeScale: 4,
  cycles: 2,
  maximumCycles: 100,
  physicalNoise: { numerator: '1', denominator: '100' },
  assertedThreshold: { numerator: '1', denominator: '50' },
  assertedC: { numerator: '1', denominator: '4' },
  assertedc: { numerator: '1', denominator: '1' },
  targetFailure: { numerator: '1', denominator: '4' },
  maxIntegerBits: 1024,
  maxPowerWork: 1000,
  externallyJustifiedTheoremAssumptions: true,
};
test('externally asserted theorem constants yield exact conservative finite cycle envelope with explicit scope', () => {
  const p = evaluateSingleShotConditionalExactEnvelope(r);
  assert.equal(p.status, 'conditional-envelope-evaluated');
  assert.equal(p.certificate?.integerExponent, '4');
  assert.deepEqual(p.certificate?.failureUpperAtRequestedCycles, {
    numerator: '1',
    denominator: '8',
  });
  assert.equal(p.certificate?.maximumAdmittedCyclesWithinCap, 4);
  const fractional = evaluateSingleShotConditionalExactEnvelope({
    ...r,
    conservativeScale: 5,
    assertedc: { numerator: '1', denominator: '2' },
  });
  assert.equal(fractional.certificate?.integerExponent, '2');
  assert.deepEqual(fractional.certificate?.cappedPerCycleFailureUpper, {
    numerator: '1',
    denominator: '4',
  });
  assert.equal(
    evaluateSingleShotConditionalExactEnvelope({
      ...r,
      externallyJustifiedTheoremAssumptions: false,
    }).status,
    'external-theorem-assumptions-not-asserted',
  );
  assert.equal(
    evaluateSingleShotConditionalExactEnvelope({ ...r, physicalNoise: r.assertedThreshold }).status,
    'not-strictly-below-asserted-threshold',
  );
});
