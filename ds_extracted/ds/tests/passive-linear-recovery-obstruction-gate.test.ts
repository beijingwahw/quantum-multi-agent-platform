import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPassiveLinearRecoveryObstructionGate } from '../src/core/qpu/passive-linear-recovery-obstruction-gate.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
const zero = [
    { photons: 0, probability: f(1, 2) },
    { photons: 4, probability: f(1, 2) },
  ],
  one = [{ photons: 2, probability: f(1) }];
const model = {
  inputBits: [
    { zero: [zero], one: [one] },
    { zero: [zero], one: [one] },
  ],
  fixedAuxiliary: [],
  modeUnitary: [
    [z(3, 5), z(4, 5)],
    [z(-4, 5), z(3, 5)],
  ],
  readoutMode: 0,
  targetZero: zero,
  targetOne: one,
  targetTruthTable: [0, 1, 1, 0] as const,
  maxPhotonCutoff: 8,
  maxInputWords: 4,
  maxIntegerBits: 128,
};
test('core obstruction excludes strict XOR tolerance across all declared-preparation passive networks, never admits synthesis on weak bound', () => {
  const p = certifyPassiveLinearRecoveryObstructionGate({
    model,
    maxTraceDistancePerWord: f(1, 100),
  });
  assert.equal(p.status, 'certified-passive-linear-independent-preparation-target-excluded');
  assert.equal(p.certificate?.allPassiveNetworksWithDeclaredPreparationExcluded, true);
  const q = certifyPassiveLinearRecoveryObstructionGate({ model, maxTraceDistancePerWord: f(1) });
  assert.equal(q.status, 'passive-linear-obstruction-inconclusive');
  assert.equal(q.certificate?.successfulPhysicalRealizationEstablished, false);
});
