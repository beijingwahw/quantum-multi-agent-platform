import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateSymmetryDistance } from '../src/research/symmetry-diamond-floor.js';
const cases = Array.from({ length: 24 }, (_, id) => {
  const n = 2 + (id % 5),
    precision = 4 + (id % 3),
    exponent = 1 + ((id * 3) % ((1 << precision) - 1));
  const floor = evaluateSymmetryDistance(
    {
      kind: 'diagonal-phase-polynomial',
      qubits: n,
      phaseDenominator: 1 << (precision - 1),
      terms: [{ support: Array.from({ length: n }, (_, i) => i), phaseNumerator: exponent }],
    },
    n - 1,
  );
  return {
    id,
    floor,
    alphaNumerator: Number(floor.symbolicFloor.alphaNumerator),
    alphaDenominator: Number(floor.symbolicFloor.denominator),
    betaNumerator: Number(floor.symbolicFloor.betaNumerator),
    betaDenominator: Number(floor.symbolicFloor.denominator),
  };
});
const py = fileURLToPath(new URL('./symmetry-chord-scipy.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [py], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; weight: number; distance: number }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  const weightError = Math.abs(o.weight - c.floor.chordMixture!.secondProbabilityApprox),
    distanceError = Math.abs(o.distance - c.floor.mixedUnitaryDiamondFloorApprox);
  assert.ok(weightError < 1e-6);
  assert.ok(distanceError < 1e-12);
  return { id: c.id, weightError, distanceError };
});
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: rows.length,
      maxWeightError: Math.max(...rows.map((r) => r.weightError)),
      maxDistanceError: Math.max(...rows.map((r) => r.distanceError)),
      rows,
    },
    null,
    2,
  ),
);
