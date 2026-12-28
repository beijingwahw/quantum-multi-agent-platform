import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { certifyDaviesMirror } from '../src/research/davies-mirror.js';
const families = [
  ['Z'],
  ['ZZ'],
  ['XX', 'ZZ'],
  ['ZZI', 'IZZ'],
  ['XXX', 'ZZI', 'IZZ'],
  ['XXXX', 'ZZII', 'IIZZ'],
  ['XIXI', 'IXIX', 'ZZZZ'],
];
const cases = families.flatMap((words, i) =>
  [
    { numerator: 11, denominator: 10 },
    { numerator: 2, denominator: 1 },
    { numerator: 5, denominator: 1 },
  ].map((odds, j) => ({
    id: i + ':' + j,
    qubits: words[0]!.length,
    stabilizers: words.map((pauli) => ({ pauli, sign: 1 as const })),
    odds,
    logSeriesTerms: 64,
    maxErrorConfigurations: 4096,
  })),
);
const script = fileURLToPath(new URL('./davies-mirror-scipy-crosscheck.py', import.meta.url));
const result = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (result.error || result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
const rows = JSON.parse(result.stdout) as Array<{
  id: string;
  fullStates: number;
  quotientStates: number;
  crossNormMax: number;
  unchargedGap: number;
  chargedGap: number | null;
  fullClassicalGap: number;
}>;
assert.equal(rows.length, cases.length);
function value(x: { numerator: string; denominator: string }) {
  // This comparison is numerical, independent of the exact certificate.
  return Number(x.numerator) / Number(x.denominator);
}
const checked = cases.map((c, i) => {
  const s = rows[i]!,
    a = certifyDaviesMirror(c);
  assert.equal(s.id, c.id);
  assert.equal(s.quotientStates, a.quotient?.states);
  assert.ok(s.crossNormMax < 1e-10);
  assert.ok(value(a.quotient!.unchargedGapLower) <= s.unchargedGap + 1e-10);
  if (s.chargedGap !== null) assert.ok(value(a.chargedGapLower) <= s.chargedGap + 1e-10);
  assert.ok(value(a.quantumGapLower!) <= s.fullClassicalGap + 1e-10);
  return {
    ...s,
    certifiedUnchargedLower: value(a.quotient!.unchargedGapLower),
    certifiedChargedLower: value(a.chargedGapLower),
    certifiedQuantumLower: value(a.quantumGapLower!),
  };
});
console.log(
  JSON.stringify(
    {
      cases: checked.length,
      rows: checked,
      scope:
        'actual scipy independent finite classical sector diagonalization; theorem-derived quantum lower, not hardware memory lifetime',
    },
    null,
    2,
  ),
);
