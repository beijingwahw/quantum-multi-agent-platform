import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCoherentInteractionIntervention as evaluate,
  type CoherentInteractionRequest,
} from '../src/research/coherent-interaction-intervention.js';
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const base: CoherentInteractionRequest = {
  contextId: 'kickback',
  qubits: 2,
  initialRealNumerators: [1, 1, -1, -1],
  initialImagNumerators: [0, 0, 0, 0],
  gates: [
    { kind: 'cnot', control: 0, target: 1 },
    { kind: 'h', qubit: 0 },
  ],
  readoutQubit: 0,
  label: 1,
  maxIntegerBits: 4096,
};
test('phase kickback differentiates coherent, dephased and bypass channels', () => {
  const r = evaluate(base);
  assert.deepEqual(r.coherent.correctLabelProbability, p(1));
  assert.deepEqual(r.incoherentControl.correctLabelProbability, p(1, 2));
  assert.deepEqual(r.bypass.correctLabelProbability, p(0));
  assert.deepEqual(r.coherenceSpecificContrast, p(1, 2));
});
test('classical control information flows even after coherence removal', () => {
  const r = evaluate({
    ...base,
    initialRealNumerators: [0, 1, 0, 0],
    gates: [{ kind: 'cnot', control: 0, target: 1 }],
    readoutQubit: 1,
  });
  assert.deepEqual(r.coherent.correctLabelProbability, p(1));
  assert.deepEqual(r.incoherentControl.correctLabelProbability, p(1));
  assert.deepEqual(r.bypass.correctLabelProbability, p(0));
  assert.deepEqual(r.coherenceSpecificContrast, p(0));
  assert.deepEqual(r.classicalInteractionContrast, p(1));
});
test('complex input and local gates preserve exact probability; malformed controls reject', () => {
  const r = evaluate({
    ...base,
    initialRealNumerators: [1, 0, 0, 0],
    initialImagNumerators: [0, 1, 0, 0],
    gates: [
      { kind: 's', qubit: 0 },
      { kind: 'z', qubit: 0 },
      { kind: 'h', qubit: 0 },
    ],
    label: 0,
  });
  assert.deepEqual(r.coherent.correctLabelProbability, p(1));
  assert.deepEqual(r.coherenceSpecificContrast, p(0));
  assert.throws(
    () => evaluate({ ...base, gates: [{ kind: 'cnot', control: 0, target: 0 }] }),
    /CNOT/,
  );
});
