import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compareErasureCnotKrausProbe } from '../src/research/erasure-logical-cnot-kraus.js';
let seed = 271;
const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
const phases = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const vector = () => Array.from({ length: 4 }, () => phases[(next() >>> 16) % 4]!);
const cases = Array.from({ length: 32 }, (_, i) => {
  const c1 = 1 + ((next() >>> 16) % 20),
    c2 = 1 + ((next() >>> 16) % 20),
    c3 = 1 + ((next() >>> 16) % 20);
  const c4 = i % 2 === 0 ? c3 : 1 + ((next() >>> 16) % 20),
    c5 = i % 2 === 0 ? c2 : 1 + ((next() >>> 16) % 20);
  const denominator = 1000;
  const pI =
    denominator -
    4 * c1 -
    2 * (c2 + c3 + c4 + c5) -
    2 * Math.abs(c2 - c5) -
    2 * Math.abs(c3 - c4) -
    (i % 2 === 0 ? 0 : 5);
  return { rates: [pI, c1, c2, c3, c4, c5], denominator, input: vector(), probe: vector() };
});
interface DenseResult {
  spectrum: number[];
  groupedEvent: number;
  twirledEvent: number;
  groupedSurvival: number;
  twirledSurvival: number;
}
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./erasure-cnot-kraus-numpy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 30_000 },
);
assert.equal(run.status, 0, run.stderr);
const dense = JSON.parse(run.stdout) as DenseResult[];
const val = (f: { numerator: string; denominator: string }) =>
  Number(f.numerator) / Number(f.denominator);
let maxError = 0;
for (const [i, c] of cases.entries()) {
  const vector = (v: number[][]) =>
    v.map(([re, im]) => ({ realNumerator: re!, imaginaryNumerator: im!, denominator: 2 }));
  const exact = compareErasureCnotKrausProbe(
    {
      contextId: 'numpy',
      orderedQubits: ['a', 'b'],
      maxRationalBits: 256,
      rates: c.rates.map((numerator) => ({ numerator, denominator: c.denominator })),
    },
    vector(c.input),
    vector(c.probe),
  );
  const reference = dense[i]!;
  for (const key of ['groupedEvent', 'twirledEvent', 'groupedSurvival', 'twirledSurvival'] as const)
    maxError = Math.max(maxError, Math.abs(val(exact[key]) - reference[key]));
  const spectrum = exact.bellSpectrum.map((e) => val(e.mass)).sort((a, b) => a - b);
  for (const [j, x] of spectrum.entries())
    maxError = Math.max(maxError, Math.abs(x - reference.spectrum[j]!));
  assert.equal(exact.tracePreserving, i % 2 === 0);
}
assert.ok(maxError < 1e-12);
console.log(
  JSON.stringify(
    { cases: cases.length, maxError, scope: 'dense complex Kraus vs exact rational' },
    null,
    2,
  ),
);
