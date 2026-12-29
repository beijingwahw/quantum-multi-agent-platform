import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateGaussianDisplacementEvidence,
  type GaussianDisplacementEvidenceRequest,
} from '../src/research/gaussian-displacement-evidence.js';
let seed = 7804;
const rnd = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 5) - 2;
const cases: GaussianDisplacementEvidenceRequest[] = Array.from({ length: 32 }, (_, id) => {
  const modes = 1 + (id % 4),
    n = 2 * modes,
    B = Array.from({ length: modes }, () => Array<number>(modes).fill(0));
  for (let i = 0; i < modes; i++) for (let j = 0; j <= i; j++) B[i]![j] = B[j]![i] = rnd();
  const S = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) =>
      i === j ? 1 : i < modes && j >= modes ? B[i]![j - modes]! : 0,
    ),
  );
  const A = Array.from({ length: n }, () => Array.from({ length: n }, rnd));
  const gram = (m: number[][]) =>
    m.map((a) => m.map((b) => a.reduce((s, x, i) => s + x * b[i]!, 0)));
  return {
    contextId: String(id),
    modes,
    pureCovarianceNumerators: gram(S),
    pureCovarianceDenominator: 2,
    displacementRNumerators: gram(A),
    displacementRDenominator: 1 + (id % 11),
    maxTvd: { numerator: 1, denominator: 10 },
  };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./gaussian-displacement-scipy.py', import.meta.url))],
  { encoding: 'utf8', input: JSON.stringify(cases), timeout: 60000 },
);
if (p.error || p.status !== 0) throw new Error(p.error?.message ?? p.stderr);
const oracle = JSON.parse(p.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: string; trace: number; minimumEigenvalue: number }>;
};
assert.equal(oracle.rows.length, cases.length);
let maximumTraceError = 0,
  strictlyPClassical = 0,
  strictlyNonclassical = 0;
for (const [i, c] of cases.entries()) {
  const a = evaluateGaussianDisplacementEvidence(c),
    b = oracle.rows[i]!;
  assert.equal(c.contextId, b.id);
  const t = Number(a.traceInverseNoise.numerator) / Number(a.traceInverseNoise.denominator),
    error = Math.abs(t - b.trace);
  assert.ok(error < 1e-10);
  maximumTraceError = Math.max(maximumTraceError, error);
  if (b.minimumEigenvalue > 1e-10) {
    assert.equal(a.outputPClassicalCertified, true);
    strictlyPClassical++;
  }
  if (b.minimumEigenvalue < -1e-10) {
    assert.equal(a.outputPClassicalCertified, false);
    strictlyNonclassical++;
  }
}
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      maximumTraceError,
      strictlyPClassical,
      strictlyNonclassical,
    },
    null,
    2,
  ),
);
