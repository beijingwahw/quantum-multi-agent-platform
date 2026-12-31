import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAuxiliaryStarPerturbation,
  type AuxiliaryStarPerturbationRequest,
} from '../src/research/auxiliary-star-perturbation.js';
const q = (rationalNumerator: number, sqrt2Numerator = 0, denominator = 1) => ({
  rationalNumerator,
  sqrt2Numerator,
  denominator,
});
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base: AuxiliaryStarPerturbationRequest = {
  gate: {
    contextId: 'perturbation',
    coupling110: q(1),
    coupling111: q(1),
    target: 'toffoli',
    correction: 'control-pair-cz',
    maxIntegerBits: 256,
  },
  pulseAreaInPi: p(1),
  residualDetuningOverCoupling: p(0),
};
test('resonant pi pulse has exact zero perturbation bound; target sign certificate is separate', () => {
  const r = evaluateAuxiliaryStarPerturbation(base);
  assert.ok(r.maximumInputLeakage < 1e-28);
  assert.equal(r.unconditionalChoiFidelityAgainstIdealReflection, 1);
  assert.deepEqual(r.operatorErrorUpperBound, { numerator: '0', denominator: '1' });
  assert.deepEqual(r.worstPureInputFidelityLowerBoundAgainstIdealReflection, {
    numerator: '1',
    denominator: '1',
  });
  assert.equal(r.requestedTargetMatchesIdealReflection, true);
  const wrong = evaluateAuxiliaryStarPerturbation({
    ...base,
    gate: { ...base.gate, correction: 'none' },
  });
  assert.equal(wrong.requestedTargetMatchesIdealReflection, false);
  assert.equal(wrong.unconditionalChoiFidelityAgainstIdealReflection, 1);
});
test('half pulse fully leaks the bright input but average computational acceptance and conditional Choi are not that worst case', () => {
  const r = evaluateAuxiliaryStarPerturbation({ ...base, pulseAreaInPi: p(1, 2) });
  assert.equal(r.maximumInputLeakage, 1);
  assert.equal(r.meanComputationalAcceptance, 7 / 8);
  assert.ok(Math.abs(r.unconditionalChoiFidelityAgainstIdealReflection - 49 / 64) < 1e-14);
  assert.ok(Math.abs(r.conditionalChoiFidelityAgainstIdealReflection - 7 / 8) < 1e-14);
});
test('small rational detuning gets an exact directed error and leakage bound; large or negative pulse areas fail closed', () => {
  const r = evaluateAuxiliaryStarPerturbation({ ...base, residualDetuningOverCoupling: p(1, 100) });
  assert.deepEqual(r.operatorErrorUpperBound, { numerator: '71', denominator: '2260' });
  const bound = BigInt(r.maximumInputLeakageUpperBound.numerator);
  const den = BigInt(r.maximumInputLeakageUpperBound.denominator);
  assert.ok(r.maximumInputLeakage <= Number(bound) / Number(den));
  assert.throws(
    () => evaluateAuxiliaryStarPerturbation({ ...base, pulseAreaInPi: p(-1) }),
    /domain/,
  );
  assert.throws(
    () => evaluateAuxiliaryStarPerturbation({ ...base, residualDetuningOverCoupling: p(17) }),
    /domain/,
  );
});
