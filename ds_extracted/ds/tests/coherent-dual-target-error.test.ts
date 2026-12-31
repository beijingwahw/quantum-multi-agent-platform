import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCoherentDualTargetError as evaluate,
  type CoherentDualTargetErrorRequest,
} from '../src/research/coherent-dual-target-error.js';
const e = { cosHalfNumerator: 3, sinHalfNumerator: 4, denominator: 5 },
  dual = { id: 'a', control: 0, targets: [1, 2], mixedTargetXX: e };
const base: CoherentDualTargetErrorRequest = {
  contextId: 'xx',
  qubits: 3,
  gates: [dual],
  maxTerms: 1000,
  maxWork: 10000,
  maxIntegerBits: 16384,
};
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('repeated same-sign and inverse correlated XX rotations are not independent gate errors', () => {
  const one = evaluate(base);
  assert.deepEqual(one.coherentNonidentityProbability, p(16, 25));
  const two = evaluate({ ...base, gates: [dual, { ...dual, id: 'b' }] });
  assert.deepEqual(two.coherentNonidentityProbability, p(576, 625));
  assert.deepEqual(two.independentTwirledNonidentityProbability, p(288, 625));
  const back = evaluate({
    ...base,
    gates: [dual, { ...dual, id: 'b', mixedTargetXX: { ...e, sinHalfNumerator: -4 } }],
  });
  assert.deepEqual(back.coherentNonidentityProbability, p(0));
  assert.deepEqual(back.independentTwirledNonidentityProbability, p(288, 625));
});
test('a later ideal CNOT propagates both target errors as one correlated support', () => {
  const r = evaluate({ ...base, gates: [dual, { id: 'b', control: 1, targets: [2] }] });
  assert.deepEqual(
    r.distribution.find((x) => x.errorMask !== '0'),
    { errorMask: '2', coherentProbability: p(16, 25), independentTwirledProbability: p(16, 25) },
  );
  assert.throws(() => evaluate({ ...base, maxTerms: 1 }), /term cap/);
  assert.throws(
    () => evaluate({ ...base, gates: [{ ...dual, mixedTargetXX: { ...e, sinHalfNumerator: 3 } }] }),
    /unitary/,
  );
});
test('nonoverlapping propagated supports have the same single-error probabilities as independent twirl', () => {
  const r = evaluate({
    ...base,
    qubits: 5,
    gates: [dual, { ...dual, id: 'b', control: 0, targets: [3, 4] }],
  });
  assert.equal(r.distribution.length, 4);
  assert.ok(
    r.distribution.every(
      (x) =>
        JSON.stringify(x.coherentProbability) === JSON.stringify(x.independentTwirledProbability),
    ),
  );
});
