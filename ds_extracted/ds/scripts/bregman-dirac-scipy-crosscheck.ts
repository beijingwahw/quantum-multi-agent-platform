import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evolveBregmanDiracSchedule } from '../src/research/bregman-dirac-schedule.js';
let seed = 812;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
const cases = Array.from({ length: 12 }, (_, id) => {
  const n = 4 + (id % 5),
    a = Array.from({ length: 2 * n }, random),
    b = Array.from({ length: 2 * n }, random),
    norm = Math.hypot(...a, ...b);
  return {
    id,
    startTime: 0.4 + id / 40,
    endTime: 1.2 + id / 20,
    length: 2 * Math.PI,
    speedOfLight: 0.7 + id / 40,
    mass: 0.5 + (id % 4) / 4,
    objective: Array.from({ length: n }, () => 2 * random()),
    objectiveTolerance: 0.1,
    initialReal: a.map((x) => x / norm),
    initialImag: b.map((x) => x / norm),
  };
});
const script = fileURLToPath(new URL('./bregman-dirac-scipy-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; real: number[]; imag: number[]; norm: number }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  const e = (scheme: 'lie' | 'strang', steps: number) => {
    const dt = (c.endTime - c.startTime) / steps;
    const scalings = Array.from({ length: steps }, (_, j) => {
      const t = c.startTime + (j + (scheme === 'strang' ? 0.5 : 0)) * dt;
      return { gamma1: 0.1 * Math.sin(t), gamma2: 0.2 * Math.log(t), gamma3: -0.1 * t };
    });
    const r = evolveBregmanDiracSchedule({ ...c, scheme, scalings });
    return {
      error: Math.hypot(
        ...r.real.map((v, j) => v - o.real[j]!),
        ...r.imag.map((v, j) => v - o.imag[j]!),
      ),
      normDrift: r.maxNormDrift,
    };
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
    lieRatio: l.error / ld.error,
    strangRatio: s.error / sd.error,
    lieError32: ld.error,
    strangError32: sd.error,
    maxNormDrift: Math.max(l.normDrift, ld.normDrift, s.normDrift, sd.normDrift),
  };
});
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: rows.length, rows }, null, 2),
);
