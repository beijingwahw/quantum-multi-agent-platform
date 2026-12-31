import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateCoherentInteractionIntervention,
  type CoherentInteractionRequest,
  type InteractionGate,
} from '../src/research/coherent-interaction-intervention.js';
let seed = 16321;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
const gates = ['h', 's', 'x', 'z'] as const;
const cases: CoherentInteractionRequest[] = Array.from({ length: 40 }, (_, i) => {
  const n = 2 + (i % 3),
    N = 1 << n;
  const g: InteractionGate[] = Array.from({ length: 8 + (i % 8) }, () => {
    const j = rnd() % n;
    if (rnd() % 3 === 0)
      return { kind: 'cnot', control: j, target: (j + 1 + (rnd() % (n - 1))) % n };
    return { kind: gates[rnd() % 4]!, qubit: j };
  });
  return {
    contextId: String(i),
    qubits: n,
    initialRealNumerators: Array.from({ length: N }, () => (rnd() % 7) - 3),
    initialImagNumerators: Array.from({ length: N }, () => (rnd() % 7) - 3),
    gates: g,
    readoutQubit: rnd() % n,
    label: (rnd() % 2) as 0 | 1,
    maxIntegerBits: 4096,
  };
});
const r = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./coherent-interaction-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (r.error || r.status !== 0) throw new Error(r.error?.message ?? r.stderr);
const o = JSON.parse(r.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: string; probabilities: number[] }>;
};
let maxError = 0;
assert.equal(o.rows.length, cases.length);
for (const [i, c] of cases.entries()) {
  const a = evaluateCoherentInteractionIntervention(c),
    b = o.rows[i]!;
  assert.equal(c.contextId, b.id);
  [a.coherent, a.incoherentControl, a.bypass].forEach((v, j) => {
    const e = Math.abs(
      Number(v.correctLabelProbability.numerator) / Number(v.correctLabelProbability.denominator) -
        b.probabilities[j]!,
    );
    maxError = Math.max(maxError, e);
    assert.ok(e < 1e-11);
  });
}
console.log(
  JSON.stringify(
    { scipyVersion: o.scipyVersion, cases: cases.length, comparisons: 3 * cases.length, maxError },
    null,
    2,
  ),
);
