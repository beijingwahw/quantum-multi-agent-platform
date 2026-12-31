import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluatePairedFermionNegativity } from '../src/research/paired-fermion-negativity.js';
let seed = 41374;
const rnd = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 5) - 2;
const pop = (m: number) => m.toString(2).split('1').length - 1;
const cases = Array.from({ length: 32 }, (_, id) => {
  const pairModes = 2 + (id % 3),
    occupiedPairs = 1 + (id % (pairModes - 1));
  const masks = Array.from({ length: 1 << pairModes }, (_, m) => m).filter(
    (m) => pop(m) === occupiedPairs,
  );
  const components = Array.from({ length: 1 + (id % 2) }, (_, j) => {
    const raw = masks.map((mask) => ({ mask, real: rnd(), imaginary: rnd() }));
    const amplitudes = raw.some((a) => a.real !== 0 || a.imaginary !== 0)
      ? raw
      : [{ mask: masks[0]!, real: 1, imaginary: 0 }];
    return {
      id: String(j),
      amplitudes,
      probabilityNumerator: 1,
      probabilityDenominator: 1 + (id % 2),
    };
  });
  return {
    id,
    contextId: 'dense-fermion-' + id,
    pairModes,
    occupiedPairs,
    components,
    maxIntegerBits: 64,
  };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./paired-fermion-negativity-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: number;
    negativity: number;
    traceDeviation: number;
    pureFullNegativity: number | null;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
let maxIntervalWidth = 0,
  maxMidpointError = 0,
  maxPureMidpointError = 0,
  excluded = 0;
for (const [i, c] of cases.entries()) {
  const a = evaluatePairedFermionNegativity(c),
    o = oracle.rows[i]!,
    v = a.negativityInterval;
  assert.equal(c.id, o.id);
  const lo = Number(v.lowerNumerator) / Number(v.denominator),
    hi = Number(v.upperNumerator) / Number(v.denominator);
  assert.ok(o.negativity >= lo - 1e-12 && o.negativity <= hi + 1e-12);
  assert.ok(o.traceDeviation < 1e-12);
  maxIntervalWidth = Math.max(maxIntervalWidth, hi - lo);
  maxMidpointError = Math.max(maxMidpointError, Math.abs((lo + hi) / 2 - o.negativity));
  if (a.pureFullParticleNegativity !== null) {
    const f = a.pureFullParticleNegativity,
      pl = Number(f.lowerNumerator) / Number(f.denominator),
      pu = Number(f.upperNumerator) / Number(f.denominator);
    assert.ok(
      o.pureFullNegativity !== null &&
        o.pureFullNegativity >= pl - 1e-12 &&
        o.pureFullNegativity <= pu + 1e-12,
    );
    maxPureMidpointError = Math.max(
      maxPureMidpointError,
      Math.abs((pl + pu) / 2 - o.pureFullNegativity),
    );
  } else assert.equal(o.pureFullNegativity, null);
  if (a.slaterMixturesExcluded) excluded++;
}
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      maxIntervalWidth,
      maxMidpointError,
      maxPureMidpointError,
      excludedSlaterMixtures: excluded,
    },
    null,
    2,
  ),
);
