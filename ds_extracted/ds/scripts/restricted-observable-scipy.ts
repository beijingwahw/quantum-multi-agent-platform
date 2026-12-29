import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateRestrictedObservableWitness } from '../src/research/restricted-observable-witness.js';
const cases = Array.from({ length: 32 }, (_, id) => ({
  id,
  visibleCoupling: 1 + (id % 7),
  extraCoupling: ((id * 3) % 13) - 6,
  failureNumerator: 1,
  failureDenominator: 100,
  maxShots: 10000,
  maxPowerBits: 50000,
}));
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./restricted-observable-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: number;
    zeroWeight: number;
    otherWeights: number[];
    radius: number;
    restrictedCharacteristicError: number;
    orderedMomentDifferenceImag: number;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
const value = (f: { numerator: string; denominator: string }) =>
  Number(f.numerator) / Number(f.denominator);
let maxWeightError = 0,
  maxCharacteristicError = 0;
for (const [i, c] of cases.entries()) {
  const o = oracle.rows[i]!,
    r = evaluateRestrictedObservableWitness(c);
  assert.equal(c.id, o.id);
  assert.ok(Math.abs(Math.sqrt(Number(r.squaredSpectralRadius)) - o.radius) < 1e-12);
  maxWeightError = Math.max(
    maxWeightError,
    Math.abs(value(r.qutritZeroWeight) - o.zeroWeight),
    ...o.otherWeights.map((v) => Math.abs(value(r.qutritEachNonzeroLineWeight) - v)),
  );
  maxCharacteristicError = Math.max(maxCharacteristicError, o.restrictedCharacteristicError);
  assert.equal(o.orderedMomentDifferenceImag, 1);
}
assert.ok(maxWeightError < 1e-12 && maxCharacteristicError < 1e-12);
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      maxWeightError,
      maxCharacteristicError,
    },
    null,
    2,
  ),
);
