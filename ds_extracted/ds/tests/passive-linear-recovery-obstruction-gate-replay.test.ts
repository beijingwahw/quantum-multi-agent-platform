import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPassiveLinearRecoveryObstructionGate } from '../src/core/qpu/passive-linear-recovery-obstruction-gate.js';
import { verifyPassiveLinearRecoveryObstructionGate } from '../src/core/qpu/passive-linear-recovery-obstruction-gate-replay.js';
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
test('independent tolerance replay rejects altered cap and forged physical admission', () => {
  const r = { model, maxTraceDistancePerWord: f(1, 100) },
    p = certifyPassiveLinearRecoveryObstructionGate(r);
  assert.equal(
    verifyPassiveLinearRecoveryObstructionGate(r, p).status,
    'verified-passive-linear-obstruction-gate-decision',
  );
  assert.equal(
    verifyPassiveLinearRecoveryObstructionGate({ ...r, maxTraceDistancePerWord: f(1) }, p).status,
    'proof-mismatch',
  );
  const bad = structuredClone(p);
  bad.certificate!.allPassiveNetworksWithDeclaredPreparationExcluded = false;
  assert.equal(verifyPassiveLinearRecoveryObstructionGate(r, bad).status, 'proof-mismatch');
});
