import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { optimizeIqpOrthogonalGibbs } from '../src/research/iqp-orthogonal-gibbs.js';
import { evaluateIqpProductEnergy } from '../src/research/iqp-product-energy.js';
let seed = 123;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
const cases = Array.from({ length: 12 }, (_, id) => {
  const n = 2 + (id % 4),
    rotation = () => ({ rx: random(), ry: random(), rz: random() }),
    edges = Array.from({ length: n - 1 }, (_, i) => ({ left: i, right: i + 1 }));
  return {
    id,
    qubits: n,
    beta: 0.5 + id / 5,
    before: Array.from({ length: n }, rotation),
    after: Array.from({ length: n }, rotation),
    iqp: edges.map((e) => ({ ...e, angle: 2 * random() })),
    zz: edges.map((e) => ({ ...e, coefficient: 2 * random() })),
    xCoefficients: Array.from({ length: n }, random),
  };
});
const script = fileURLToPath(new URL('./iqp-gibbs-scipy-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: number;
    energies: number[];
    optimalFreeEnergy: number;
    globalFreeEnergy: number;
    unitaryDeviation: number;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const actual = optimizeIqpOrthogonalGibbs(c),
    o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  const maxEnergyError = Math.max(
    ...actual.basisEnergies.map((v, j) => Math.abs(v - o.energies[j]!)),
  );
  const freeEnergyError = Math.abs(actual.optimalFreeEnergy - o.optimalFreeEnergy);
  assert.ok(maxEnergyError < 1e-10 && freeEnergyError < 1e-10);
  assert.ok(actual.optimalFreeEnergy >= o.globalFreeEnergy - 1e-10);
  let maxSparseEnergyError = 0,
    peakTerms = 0;
  for (let w = 0; w < 1 << c.qubits; w++) {
    const basisBits = Array.from({ length: c.qubits }, (_, q) => String((w >> q) & 1)).join('');
    const sparse = evaluateIqpProductEnergy({
      ...c,
      basisBits,
      maxTerms: 20000,
      maxOperations: 1_000_000,
    });
    assert.equal(sparse.status, 'evaluated');
    maxSparseEnergyError = Math.max(maxSparseEnergyError, Math.abs(sparse.energy - o.energies[w]!));
    peakTerms = Math.max(peakTerms, sparse.peakTerms);
  }
  assert.ok(maxSparseEnergyError < 1e-10);
  return {
    id: c.id,
    maxEnergyError,
    maxSparseEnergyError,
    peakTerms,
    freeEnergyError,
    variationalGap: actual.optimalFreeEnergy - o.globalFreeEnergy,
    unitaryDeviation: o.unitaryDeviation,
  };
});
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: rows.length, rows }, null, 2),
);
