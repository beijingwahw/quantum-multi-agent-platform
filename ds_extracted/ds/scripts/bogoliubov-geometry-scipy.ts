import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateBogoliubovPositiveGeometry,
  type BogoliubovGeometryRequest,
} from '../src/research/bogoliubov-positive-geometry.js';
let seed = 39829;
const random = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 7) - 3;
const coeff = () => [random(), random()] as const;
const cases: BogoliubovGeometryRequest[] = Array.from({ length: 24 }, (_, id) => {
  const n = 1 + (id % 3),
    transitions: Array<BogoliubovGeometryRequest['transitions'][number]> = [];
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) {
      if (i < j)
        transitions.push({ sector: 'number', first: i, second: j, mu: coeff(), nu: coeff() });
      transitions.push({ sector: 'pair', first: i, second: j, mu: coeff(), nu: coeff() });
    }
  return {
    contextId: String(id),
    energies: Array.from({ length: n }, (_, i) => 10 ** i),
    energyDenominator: 1 + (id % 3),
    couplingDenominator: 1 + (id % 4),
    mode: id % n,
    occupations: Array.from({ length: n }, () => Math.abs(random()) % 2),
    transitions,
    maxIntegerBits: 512,
  };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./bogoliubov-geometry-scipy.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' },
  },
);
if (p.error || p.status !== 0) throw new Error(p.error?.message ?? p.stderr);
const oracle = JSON.parse(p.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: string;
    plus: number[];
    minusMagnitude: number[];
    manyBody: number[][];
    vacuum: number[][];
    single: number[][];
  }>;
};
assert.equal(oracle.rows.length, cases.length);
let maxError = 0,
  indefinite = 0;
const metric = (g: {
  xxNumerator: string;
  xyNumerator: string;
  yyNumerator: string;
  denominator: string;
}) => [g.xxNumerator, g.xyNumerator, g.yyNumerator].map((x) => Number(x) / Number(g.denominator));
const compare = (x: number[], y: number[]) => {
  x.forEach((v, i) => {
    const error = Math.abs(v - y[i]!);
    maxError = Math.max(maxError, error);
    assert.ok(error < 1e-9);
  });
};
const flatten = (m: number[][]) => [m[0]![0]!, m[0]![1]!, m[1]![1]!];
for (const [i, c] of cases.entries()) {
  const a = evaluateBogoliubovPositiveGeometry(c),
    b = oracle.rows[i]!;
  assert.equal(c.contextId, b.id);
  for (const [v, w] of [
    [a.positiveNormSector, b.plus],
    [a.negativeNormSectorMagnitude, b.minusMagnitude],
  ] as const)
    compare([...metric(v), Number(v.imaginaryXYNumerator) / Number(v.denominator)], w);
  compare(metric(a.manyBodyMetric), flatten(b.manyBody));
  compare(metric(a.vacuumMetric), flatten(b.vacuum));
  compare(metric(a.singleModeMetric), flatten(b.single));
  if (!a.symplecticMetricPsd) indefinite++;
}
console.log(
  JSON.stringify(
    { scipyVersion: oracle.scipyVersion, cases: cases.length, maxError, indefinite },
    null,
    2,
  ),
);
