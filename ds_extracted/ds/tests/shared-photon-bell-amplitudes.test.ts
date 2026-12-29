import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSharedPhotonBellAmplitudes,
  evaluateCollectedPhotonBellFromLocalAmplitudes,
  type SharedPhotonBellRequest,
} from '../src/research/shared-photon-bell-amplitudes.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
const ideal: SharedPhotonBellRequest = {
  contextId: 'ideal',
  armA: { plus: c(0), minus: c(1) },
  armB: { plus: c(0), minus: c(1) },
  residualCoherence: c(1),
  maxIntegerBits: 256,
};
test('one shared photon supplies either detector; ideal corrected phase gives full conditional fidelity', () => {
  const r = evaluateSharedPhotonBellAmplitudes(ideal);
  assert.deepEqual(r.acceptedPerSharedPhoton, f('1', '1'));
  assert.deepEqual(r.plusPort.acceptedClick, f('1', '2'));
  assert.deepEqual(r.minusPort.acceptedClick, f('1', '2'));
  assert.deepEqual(r.weightedConditionalBellFidelity, f('1', '1'));
  assert.equal(r.clickAloneCertifiesQubitReturn, false);
  const z = evaluateSharedPhotonBellAmplitudes({ ...ideal, residualCoherence: c(0) });
  assert.deepEqual(z.weightedConditionalBellFidelity, f('1', '2'));
  assert.deepEqual(z.acceptedPerSharedPhoton, r.acceptedPerSharedPhoton);
});
test('unequal path collection reduces fidelity without squaring shared-photon acceptance', () => {
  const r = evaluateSharedPhotonBellAmplitudes({
    ...ideal,
    armB: { plus: c(0), minus: c(1, 0, 2) },
  });
  assert.deepEqual(r.acceptedPerSharedPhoton, f('5', '8'));
  assert.deepEqual(r.targetBellAndAccepted, f('9', '16'));
  assert.deepEqual(r.weightedConditionalBellFidelity, f('9', '10'));
});
test('coherent common-plus leakage changes port masses and weighted fidelity cannot average per-port percentages equally', () => {
  const arm = { plus: c(1, 0, 2), minus: c(1, 0, 2) },
    r = evaluateSharedPhotonBellAmplitudes({ ...ideal, armA: arm, armB: arm });
  assert.deepEqual(r.plusPort.acceptedClick, f('3', '8'));
  assert.deepEqual(r.minusPort.acceptedClick, f('1', '8'));
  assert.deepEqual(r.plusPort.conditionalBellFidelity, f('1', '3'));
  assert.deepEqual(r.minusPort.conditionalBellFidelity, f('1', '1'));
  assert.deepEqual(r.weightedConditionalBellFidelity, f('1', '2'));
});
test('complex optical phase is physical until corrected; path/coherence contractions and no-click guard are strict', () => {
  const shifted = { ...ideal, armB: { plus: c(0), minus: c(0, 1) } };
  assert.deepEqual(
    evaluateSharedPhotonBellAmplitudes(shifted).weightedConditionalBellFidelity,
    f('1', '2'),
  );
  assert.deepEqual(
    evaluateSharedPhotonBellAmplitudes({ ...shifted, residualCoherence: c(0, 1) })
      .weightedConditionalBellFidelity,
    f('1', '1'),
  );
  const z = evaluateSharedPhotonBellAmplitudes({
    ...ideal,
    armA: { plus: c(0), minus: c(0) },
    armB: { plus: c(0), minus: c(0) },
  });
  assert.equal(z.weightedConditionalBellFidelity, null);
  assert.equal(z.plusPort.conditionalBellFidelity, null);
  assert.throws(
    () => evaluateSharedPhotonBellAmplitudes({ ...ideal, residualCoherence: c(1, 1) }),
    /contraction/,
  );
  assert.throws(
    () => evaluateSharedPhotonBellAmplitudes({ ...ideal, armA: { plus: c(1), minus: c(1) } }),
    /contraction/,
  );
  assert.throws(
    () => evaluateSharedPhotonBellAmplitudes({ ...ideal, maxIntegerBits: 1 }),
    /budget/,
  );
});

test('Eq.35 local empty-memory return and optical collection combine once; no extra gate acceptance factor', () => {
  const node = { emptyReturnB0: c(-1, 0, 2), collectedT0: c(1, 0, 2), collectedT1: c(1, 0, 2) };
  const r = evaluateCollectedPhotonBellFromLocalAmplitudes({
    contextId: 'paper-local',
    nodeA: node,
    nodeB: node,
    residualCoherence: c(1),
    maxIntegerBits: 256,
  });
  assert.deepEqual(r.localCollectionProbability, { a: f('1', '4'), b: f('1', '4') });
  assert.deepEqual(r.localEmptyReturnProbability, { a: f('5', '8'), b: f('5', '8') });
  assert.deepEqual(r.acceptedPerSharedPhoton, f('5', '32'));
  assert.deepEqual(r.targetBellAndAccepted, f('9', '64'));
  assert.deepEqual(r.weightedConditionalBellFidelity, f('9', '10'));
  assert.throws(
    () =>
      evaluateCollectedPhotonBellFromLocalAmplitudes({
        contextId: 'bad',
        nodeA: { ...node, collectedT0: c(2) },
        nodeB: node,
        residualCoherence: c(1),
        maxIntegerBits: 256,
      }),
    /contraction/,
  );
});
