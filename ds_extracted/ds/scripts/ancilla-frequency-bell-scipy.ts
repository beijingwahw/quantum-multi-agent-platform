import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateAncillaFrequencyBell,
  type AncillaFrequencyBellRequest,
  type AncillaFrequencySetting,
} from '../src/research/ancilla-frequency-bell.js';
let seed = 41202;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const p = () => ({ numerator: rnd() % 10, denominator: 10 });
const setting = (): AncillaFrequencySetting => {
  const vectors = [
    [5, 0, 0],
    [0, 0, 5],
    [3, 0, 4],
    [3, 0, -4],
    [0, 3, 4],
  ] as const;
  return {
    directionNumerators: vectors[rnd() % vectors.length]!,
    directionDenominator: 5,
    plusIndistinguishability: p(),
    minusIndistinguishability: p(),
    plusDelivery: p(),
    minusDelivery: p(),
  };
};
const cases: AncillaFrequencyBellRequest[] = Array.from({ length: 32 }, (_, id) => ({
  contextId: String(id),
  visibility: p(),
  alice: [setting(), setting()],
  bob: [setting(), setting()],
}));
const r = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./ancilla-frequency-bell-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (r.error || r.status !== 0) throw new Error(r.error?.message ?? r.stderr);
const oracle = JSON.parse(r.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: string; raw: number; post: number | null; supports: number[] }>;
};
const val = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
let maxError = 0;
function compare(a: number, b: number) {
  const error = Math.abs(a - b);
  maxError = Math.max(maxError, error);
  assert.ok(error < 1e-11);
}
assert.equal(oracle.rows.length, cases.length);
for (const [i, c] of cases.entries()) {
  const a = evaluateAncillaFrequencyBell(c),
    b = oracle.rows[i]!;
  assert.equal(c.contextId, b.id);
  compare(val(a.fullOutcomeChsh), b.raw);
  if (a.postselectedChsh === null) assert.equal(b.post, null);
  else {
    assert.ok(b.post !== null);
    compare(val(a.postselectedChsh), b.post);
  }
  a.pairs.forEach((p, j) => {
    compare(val(p.jointConclusiveProbability), b.supports[j]!);
  });
}
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: cases.length, maxError }, null, 2),
);
