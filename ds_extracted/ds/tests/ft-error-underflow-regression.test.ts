import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateFtCircuit,
  logicalErrorPerRound,
  surfaceCode,
} from '../src/core/qpu/ft-estimate.js';
import { parallelizeLayer, parallelEstimateFtCircuit } from '../src/core/qpu/commutation-ft.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const code = surfaceCode(3),
  profile = { logicalQubits: 2, couplings: 1, depth: 100000 },
  factory = { physicalQubits: 1, nsPerT: 1, epsilonPerT: 0, source: 'synthetic exact boundary' };
function compare(e: number, p: number, rounds: number) {
  const numerator = BigInt(rounds) * exactBinary64Units(0.1) * exactBinary64Units(p) ** 2n,
    denominator = exactBinary64Units(code.threshold) ** 2n;
  const units = exactBinary64Units(e);
  assert.ok(units * denominator >= numerator);
  assert.ok(
    (units - 1n) * denominator < numerator,
    'subnormal result must be smallest outward-rounded value',
  );
}
test('positive subnormal per-round errors cannot vanish before circuit exposure multiplication', () => {
  const pPhys = 1e-164,
    a = { pPhys, targetCircuitError: 1e-320, tFactory: factory };
  const r = estimateFtCircuit(profile, code, a);
  assert.equal(r.meetsBudget, false);
  assert.ok(r.epsilonChannel > 1e-320);
  compare(r.epsilonChannel, pPhys, r.syndromeRoundsTotal);
  const parallel = parallelEstimateFtCircuit(
    profile,
    code,
    parallelizeLayer(2, [[0, 1]]),
    a,
  ).parallel;
  compare(parallel.epsilonChannel, pPhys, parallel.syndromeRoundsTotal);
  assert.equal(parallel.meetsBudget, false);
});
test('outward-rounded subnormal errors preserve minimal positive numerical evidence', () => {
  for (const p of [1e-163, 1e-164, 1e-165, 1e-166, 1e-200]) {
    compare(logicalErrorPerRound(code, p), p, 1);
    const r = estimateFtCircuit(profile, code, { pPhys: p, tFactory: factory });
    compare(r.epsilonChannel, p, r.syndromeRoundsTotal);
  }
  assert.equal(logicalErrorPerRound(code, 0), 0);
  assert.throws(() => logicalErrorPerRound(code, -0.01), /probability/);
  assert.throws(() => logicalErrorPerRound(code, 0.001, -1), /probability/);
});
