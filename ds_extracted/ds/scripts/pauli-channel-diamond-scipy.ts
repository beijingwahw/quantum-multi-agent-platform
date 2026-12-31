import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { certifyPauliChannelDiamond } from '../src/research/pauli-channel-diamond.js';
let seed = 20261229;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const cases = Array.from({ length: 36 }, (_, id) => {
  const n = 1 + (id % 3),
    orderedQubits = Array.from({ length: n }, (_, q) => 'q' + q);
  const labels = Array.from({ length: 4 ** n }, (_, k) =>
    Array.from({ length: n }, (_, q) => 'IXYZ'[(k >> (2 * q)) & 3]).join(''),
  );
  const model = () => {
    const weights = labels.map(() => rnd() % 7),
      denominator = weights.reduce((s, p) => s + p, 0);
    return {
      contextId: 'dense-oracle-' + id,
      orderedQubits,
      outcomes: labels.map((pauli, j) => ({ pauli, numerator: weights[j]!, denominator })),
    };
  };
  return { id, reference: model(), candidate: model(), maxRationalBits: 128 };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./pauli-channel-diamond-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; spectrum: number[]; diamondNorm: number; unassisted: number | null }>;
};
const value = (f: { numerator: string; denominator: string }) =>
  Number(f.numerator) / Number(f.denominator);
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const a = certifyPauliChannelDiamond(c),
    o = oracle.rows[i]!;
  assert.equal(c.id, o.id);
  const s = [
    ...a.normalizedChoiDifference.map((v) => v.sign * value(v.absoluteEigenvalue)),
    ...Array.from({ length: Number(a.implicitZeroEigenvalues) }, () => 0),
  ].sort((x, y) => x - y);
  const spectrumError = Math.max(...s.map((v, j) => Math.abs(v - o.spectrum[j]!)));
  const normError = Math.abs(value(a.diamondNorm) - o.diamondNorm);
  const unassistedError =
    a.unassistedSingleQubit === null
      ? null
      : Math.abs(value(a.unassistedSingleQubit.outputTraceNorm) - o.unassisted!);
  assert.ok(
    spectrumError < 1e-12 &&
      normError < 1e-12 &&
      (unassistedError === null || unassistedError < 1e-12),
  );
  return { id: c.id, spectrumError, normError, unassistedError };
});
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: rows.length,
      maxSpectrumError: Math.max(...rows.map((r) => r.spectrumError)),
      maxNormError: Math.max(...rows.map((r) => r.normError)),
      maxUnassistedError: Math.max(...rows.map((r) => r.unassistedError ?? 0)),
    },
    null,
    2,
  ),
);
