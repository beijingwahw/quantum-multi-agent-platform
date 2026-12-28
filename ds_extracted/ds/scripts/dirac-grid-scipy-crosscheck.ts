import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evolveDiracGrid } from '../src/research/dirac-grid.js';
let seed = 159;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
const cases = Array.from({ length: 16 }, (_, id) => {
  const n = 4 + (id % 5),
    a = Array.from({ length: 2 * n }, random),
    b = Array.from({ length: 2 * n }, random),
    norm = Math.hypot(...a, ...b);
  return {
    id,
    length: 2 * Math.PI,
    kineticSpeed: 0.5 + id / 32,
    massEnergy: 0.5 + (id % 4) / 4,
    potential: Array.from({ length: n }, () => 2 * random()),
    initialReal: a.map((x) => x / norm),
    initialImag: b.map((x) => x / norm),
    time: 0.5 + id / 32,
  };
});
const script = fileURLToPath(new URL('./dirac-grid-scipy-crosscheck.py', import.meta.url));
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
    real: number[];
    imag: number[];
    norm: number;
    positive: number;
    negative: number;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  const e = (scheme: 'lie' | 'strang', steps: number) => {
    const r = evolveDiracGrid({ ...c, scheme, steps });
    const error = Math.hypot(
      ...r.real.map((v, j) => v - o.real[j]!),
      ...r.imag.map((v, j) => v - o.imag[j]!),
    );
    const branchError = Math.max(
      Math.abs(r.finalBranches.positive - o.positive),
      Math.abs(r.finalBranches.negative - o.negative),
    );
    assert.ok(branchError <= 2 * error + 1e-10);
    return { error, normDrift: r.maxNormDrift, branchError };
  };
  const l = e('lie', 16),
    ld = e('lie', 32),
    s = e('strang', 16),
    sd = e('strang', 32);
  assert.ok(l.error / ld.error > 1.8 && l.error / ld.error < 2.2);
  assert.ok(s.error / sd.error > 3.8 && s.error / sd.error < 4.2);
  assert.ok(sd.error < ld.error);
  return {
    id: c.id,
    gridPoints: c.potential.length,
    lieRatio: l.error / ld.error,
    strangRatio: s.error / sd.error,
    lieError32: ld.error,
    strangError32: sd.error,
    maxNormDrift: Math.max(l.normDrift, ld.normDrift, s.normDrift, sd.normDrift),
    strangBranchError32: sd.branchError,
  };
});
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: rows.length, rows }, null, 2),
);
