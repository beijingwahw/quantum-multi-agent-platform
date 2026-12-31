import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorTerminalRecoveryFidelityControls } from '../src/research/shor-terminal-recovery-fidelity-controls.js';
import { verifyShorTerminalRecoveryFidelityControls } from '../src/research/shor-terminal-recovery-fidelity-controls-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d });
const r = {
  states: [
    {
      id: 'ry60',
      blochSquared: { X: f(3, 4), Y: f(0), Z: f(1, 4) },
      measurementBasis: 'Z' as const,
    },
  ],
  injectedQubits: [0, 1, 2],
  maxIntegerBits: 128,
  maxConfigurations: 9,
};
test('independent exact fidelity replay rejects population-only proof substitution', () => {
  const p = certifyShorTerminalRecoveryFidelityControls(r),
    v = verifyShorTerminalRecoveryFidelityControls(r, p);
  assert.equal(v.status, 'verified-Shor-exact-terminal-fidelity-controls');
  const bad = structuredClone(p);
  bad.certificate!.rows[0]!.noRecoveryStateFidelity = { numerator: '1', denominator: '1' };
  assert.equal(verifyShorTerminalRecoveryFidelityControls(r, bad).status, 'proof-mismatch');
  const bad2 = structuredClone(p);
  bad2.certificate!.meanNoRecoveryPopulationFidelity.numerator = '7';
  assert.equal(verifyShorTerminalRecoveryFidelityControls(r, bad2).status, 'proof-mismatch');
});
