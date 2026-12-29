import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyBathInterferenceObservability,
  type BathInterferenceRequest,
} from '../src/research/bath-interference-observability.js';
let seed = 41205;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const cases: BathInterferenceRequest[] = Array.from({ length: 32 }, (_, id) => {
  const n = 3 + (id % 3);
  const matrix = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) matrix[i]![j] = matrix[j]![i] = (random() % 5) - 2;
  return {
    contextId: String(id),
    hoppingNumerators: matrix,
    denominator: 1 + (id % 3),
    source: 2,
    upperArm: 0,
    lowerArm: 1,
    candidateGates: [
      { site: 2, shiftNumerator: 2 },
      { site: 0, shiftNumerator: -1 },
    ],
    maxIntegerBits: 256,
    maxMultiplyAdds: 10000,
  };
});
cases.push({
  contextId: 'diamond',
  hoppingNumerators: [
    [0, 0, 1, 1],
    [0, 0, 1, -1],
    [1, 1, 0, 0],
    [1, -1, 0, 0],
  ],
  denominator: 1,
  source: 2,
  upperArm: 0,
  lowerArm: 1,
  candidateGates: [
    { site: 2, shiftNumerator: 1 },
    { site: 3, shiftNumerator: 2 },
  ],
  maxIntegerBits: 256,
  maxMultiplyAdds: 10000,
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./bath-interference-sympy.py', import.meta.url))],
  { encoding: 'utf8', input: JSON.stringify(cases), timeout: 60000 },
);
if (p.status !== 0 || p.error) throw new Error(p.error?.message ?? p.stderr);
type OracleMoment = { order: number; coefficient: string } | null;
const oracle = JSON.parse(p.stdout) as {
  sympyVersion: string;
  rows: Array<{
    id: string;
    gate: { site: number; shiftNumerator: number } | null;
    sourceToUpper: OracleMoment;
    sourceToLower: OracleMoment;
    interarm: OracleMoment;
  }>;
};
let checked = 0,
  zeroInterarm = 0;
const fields = ['sourceToUpper', 'sourceToLower', 'interarm'] as const;
for (const c of cases) {
  const actual = certifyBathInterferenceObservability(c);
  for (const row of oracle.rows.filter((r) => r.id === c.contextId)) {
    const gate = row.gate;
    const observed =
      gate === null
        ? actual.baseline
        : actual.candidates.find(
            (g) => g.site === gate.site && g.shiftNumerator === gate.shiftNumerator,
          )!;
    for (const field of fields) {
      const a = observed[field],
        b = row[field];
      if (b === null) {
        assert.equal(a, null);
        continue;
      }
      assert.ok(a !== null);
      const [num, den = '1'] = b.coefficient.split('/');
      assert.equal(a.order, b.order);
      assert.equal(BigInt(a.numerator) * BigInt(den), BigInt(num!) * BigInt(a.denominator));
    }
    if (row.interarm === null) zeroInterarm++;
    checked++;
  }
}
assert.equal(checked, cases.length * 3);
console.log(
  JSON.stringify(
    { sympyVersion: oracle.sympyVersion, models: cases.length, variants: checked, zeroInterarm },
    null,
    2,
  ),
);
