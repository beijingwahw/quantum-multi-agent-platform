import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { certifyHgpDaviesGap } from '../src/research/hgp-davies-gap.js';
let seed = 0x40063;
const rand = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
const factor = (bits: number, rows: number) => ({
  bits,
  checks: Array.from({ length: rows }, (_, i) =>
    Array.from({ length: bits }, (_, j) =>
      j < rows ? (i === j ? '1' : '0') : String(rand(2)),
    ).join(''),
  ),
});
const cases = Array.from({ length: 24 }, (_, id) => ({
  id,
  factorA: factor(2 + (id % 5), 1 + (id % 2)),
  factorB: factor(2 + ((id * 3) % 5), 1 + ((id + 1) % 2)),
  odds: [
    { numerator: 11, denominator: 10 },
    { numerator: 2, denominator: 1 },
    { numerator: 5, denominator: 1 },
  ][id % 3]!,
  maxStatesPerFactor: 1024,
}));
const script = fileURLToPath(new URL('./hgp-davies-scipy-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; gapA: number; gapB: number }>;
};
assert.equal(oracle.rows.length, cases.length);
const val = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
const rows = cases.map((c, i) => {
  const a = certifyHgpDaviesGap(c),
    o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  assert.ok(val(a.factorA.treeGapLower) <= o.gapA + 1e-10);
  assert.ok(val(a.factorB.treeGapLower) <= o.gapB + 1e-10);
  return {
    ...o,
    factorLowerA: val(a.factorA.treeGapLower),
    factorLowerB: val(a.factorB.treeGapLower),
    physicalQubits: a.physicalQubits,
    logicalQubits: a.logicalQubits,
    quantumGapLower: val(a.quantumGapLower),
  };
});
console.log(
  JSON.stringify(
    { scipyVersion: oracle.scipyVersion, cases: rows.length, factorSpectra: 2 * rows.length, rows },
    null,
    2,
  ),
);
