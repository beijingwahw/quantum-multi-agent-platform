import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorTerminalRecoveryFidelityControls } from '../src/research/shor-terminal-recovery-fidelity-controls.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const s = (id: string, X: number, Y: number, Z: number) => ({
  id,
  blochSquared: { X: f(X), Y: f(Y), Z: f(Z) },
  measurementBasis: 'Z' as const,
});
const states = [
  s('+x', 1, 0, 0),
  s('-x', 1, 0, 0),
  s('+y', 0, 1, 0),
  s('-y', 0, 1, 0),
  s('+z', 0, 0, 1),
  s('-z', 0, 0, 1),
];
test('reproduce six-state single-location ideal no-recovery control of 5/9 vs bare 1/3', () => {
  const p = certifyShorTerminalRecoveryFidelityControls({
    states,
    injectedQubits: [2],
    maxIntegerBits: 128,
    maxConfigurations: 18,
  });
  assert.equal(p.status, 'certified-Shor-exact-terminal-fidelity-controls');
  assert.deepEqual(p.certificate?.meanNoRecoveryStateFidelity, {
    numerator: '5',
    denominator: '9',
  });
  assert.deepEqual(p.certificate?.meanBareStateFidelity, { numerator: '1', denominator: '3' });
  assert.deepEqual(p.certificate?.meanIdealActiveRecoveryStateFidelity, {
    numerator: '1',
    denominator: '1',
  });
});
test('published 60-degree phase error keeps population fidelity one but full-state fidelity one fourth', () => {
  const p = certifyShorTerminalRecoveryFidelityControls({
    states: [
      { id: 'ry60', blochSquared: { X: f(3, 4), Y: f(0), Z: f(1, 4) }, measurementBasis: 'Z' },
    ],
    injectedQubits: [0],
    maxIntegerBits: 128,
    maxConfigurations: 3,
  });
  const row = p.certificate?.rows.find((x) => x.pauli === 'X');
  assert.deepEqual(row?.noRecoveryStateFidelity, { numerator: '1', denominator: '4' });
  assert.deepEqual(row?.noRecoveryPopulationFidelity, { numerator: '1', denominator: '1' });
});
