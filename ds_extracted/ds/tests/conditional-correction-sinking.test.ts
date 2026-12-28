import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileConditionalCorrectionSinking,
  type QSinkRequest,
  type QSinkOperation,
} from '../src/research/conditional-correction-sinking.js';
const base: QSinkRequest = {
  qubits: 2,
  operations: [],
  evidence: [{ id: 'decode', kind: 'external-ready-cycle', readyCycle: 10 }],
  conditionalHCycles: 3,
  frameUpdateCycles: 0,
  maxRewriteAttempts: 100,
};

const corr = (sign: 1 | -1 = 1): QSinkOperation => ({
  id: 'corr',
  kind: 'conditional-s',
  qubits: [0],
  cycles: 1,
  sign,
  conditionId: 'decode',
});
const gate = (
  id: string,
  kind: 'h' | 's' | 'sdg' | 't' | 'x' | 'cx',
  qubits: number[] = [0],
  cycles = 1,
): QSinkOperation => ({ id, kind, qubits, cycles });
test('diagonal and control-side operations sink correction, target CNOT blocks', () => {
  const r = compileConditionalCorrectionSinking({
    ...base,
    operations: [corr(), gate('s', 's'), gate('t', 't', [0], 3), gate('c', 'cx', [0, 1], 2)],
  });
  assert.equal(r.baseline.makespanCycles, 17);
  assert.equal(r.currentSchedule.makespanCycles, 11);
  assert.equal(r.savedLocalDecoderWaitCycles, 6);
  assert.deepEqual(
    r.rewrittenOperations.map((o) => o.id),
    ['s', 't', 'c', 'corr'],
  );
  const blocked = compileConditionalCorrectionSinking({
    ...base,
    operations: [corr(), gate('c', 'cx', [1, 0])],
  });
  assert.equal(blocked.rewrites.length, 0);
});
test('H then S/Sdg rewrites both signs and costs only when profitable', () => {
  for (const sign of [1, -1] as const)
    for (const b of ['s', 'sdg'] as const) {
      const r = compileConditionalCorrectionSinking({
        ...base,
        operations: [corr(sign), gate('h', 'h', [0], 3), gate('s', b, [0], 1)],
      });
      assert.equal(r.currentSchedule.makespanCycles, 13);
      assert.equal(r.baseline.makespanCycles, 15);
      assert.equal(r.rewrittenOperations[2]!.kind, 'conditional-h');
      assert.equal(
        r.rewrittenOperations[3]!.kind,
        sign === (b === 's' ? 1 : -1) ? 'conditional-frame-x' : 'conditional-frame-z',
      );
    }
  const r = compileConditionalCorrectionSinking({
    ...base,
    evidence: [{ id: 'decode', kind: 'external-ready-cycle', readyCycle: 0 }],
    operations: [corr(), gate('h', 'h', [0], 3), gate('s', 's')],
  });
  assert.equal(r.rewrites.length, 0);
});
test('decoded readiness recomputed from actual measurement producer; discard can remove conditional S without waiting', () => {
  const m: QSinkOperation = { id: 'producer', kind: 'measure-z-discard', qubits: [1], cycles: 2 };
  const d: QSinkOperation = { id: 'discard', kind: 'measure-z-discard', qubits: [0], cycles: 1 };
  const r = compileConditionalCorrectionSinking({
    ...base,
    evidence: [
      { id: 'decode', kind: 'decoded-after-measurement', producerId: 'producer', latencyCycles: 8 },
    ],
    operations: [m, corr(), d],
  });
  assert.equal(r.baseline.makespanCycles, 12);
  assert.equal(r.currentSchedule.makespanCycles, 2);
  assert.equal(r.rewrites[0]!.rule, 'discarded-z-measurement');
  assert.throws(
    () =>
      compileConditionalCorrectionSinking({ ...base, operations: [corr(), d, gate('reuse', 's')] }),
    /consumed/,
  );
  assert.throws(
    () =>
      compileConditionalCorrectionSinking({
        ...base,
        evidence: [
          {
            id: 'decode',
            kind: 'decoded-after-measurement',
            producerId: 'producer',
            latencyCycles: 8,
          },
        ],
        operations: [corr(), m],
      }),
    /causal/,
  );
});
test('flip correction sign through X, preserve stable decoder identity and bounded attempts', () => {
  const r = compileConditionalCorrectionSinking({
    ...base,
    operations: [corr(), gate('x', 'x'), gate('s', 's')],
    maxRewriteAttempts: 1,
  });
  assert.equal(r.budgetReached, true);
  assert.equal(r.rewrites.length, 1);
  const c = r.rewrittenOperations[1]!;
  assert.equal(c.kind, 'conditional-s');
  if (c.kind !== 'conditional-s') throw new Error('failed');
  assert.equal(c.sign, -1);
  assert.equal(c.conditionId, 'decode');
});

// Independent dense branch evolution oracle. Compare a SINGLE phase across
// all matrix columns per classical branch, not merely basis probabilities.
type Complex = [number, number];
const cadd = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];
const cmul = (a: Complex, b: Complex): Complex => [
  a[0] * b[0] - a[1] * b[1],
  a[0] * b[1] + a[1] * b[0],
];
const phase = (angle: number): Complex => [Math.cos(angle), Math.sin(angle)];
type Gate = ReturnType<typeof compileConditionalCorrectionSinking>['rewrittenOperations'][number];
function simulate(ops: readonly Gate[], column: number, m: number, measurementBit: number | null) {
  let state: Complex[] = Array.from({ length: 4 }, (_, i) => [i === column ? 1 : 0, 0]);
  for (const g of ops) {
    const q = g.qubits[0],
      mask = 1 << q;
    if (g.kind === 'measure-z-discard') {
      state = state.map((v, i) => (Number(Boolean(i & mask)) === measurementBit ? v : [0, 0]));
      continue;
    }
    if ('conditionId' in g && m === 0) continue;
    if (g.kind === 'cx') {
      const v: Complex[] = Array.from({ length: 4 }, () => [0, 0]);
      for (let i = 0; i < 4; i++) v[i & mask ? i ^ (1 << g.qubits[1]!) : i] = state[i]!;
      state = v;
      continue;
    }
    if (g.kind === 'cz') {
      state = state.map((v, i) => (i & mask && i & (1 << g.qubits[1]!) ? cmul(v, [-1, 0]) : v));
      continue;
    }
    const kind =
      g.kind === 'conditional-s'
        ? g.sign === 1
          ? 's'
          : 'sdg'
        : g.kind === 'conditional-h'
          ? 'h'
          : g.kind === 'conditional-frame-x'
            ? 'x'
            : g.kind === 'conditional-frame-z'
              ? 'z'
              : g.kind;
    const out: Complex[] = Array.from({ length: 4 }, () => [0, 0]);
    for (let i = 0; i < 4; i++) {
      const bit = Boolean(i & mask),
        v = state[i]!;
      if (kind === 'h') {
        out[i] = cadd(out[i]!, cmul(v, [bit ? -Math.SQRT1_2 : Math.SQRT1_2, 0]));
        out[i ^ mask] = cadd(out[i ^ mask]!, cmul(v, [Math.SQRT1_2, 0]));
      } else if (kind === 'x' || kind === 'y')
        out[i ^ mask] = cadd(out[i ^ mask]!, cmul(v, kind === 'x' ? [1, 0] : [0, bit ? -1 : 1]));
      else {
        const angle =
          kind === 's'
            ? Math.PI / 2
            : kind === 'sdg'
              ? -Math.PI / 2
              : kind === 't'
                ? Math.PI / 4
                : kind === 'tdg'
                  ? -Math.PI / 4
                  : Math.PI;
        out[i] = cadd(out[i]!, bit ? cmul(v, phase(angle)) : v);
      }
    }
    state = out;
  }
  return state;
}
function sameBranch(
  before: readonly Gate[],
  after: readonly Gate[],
  bit: number,
  outcome: number | null,
) {
  const a = Array.from({ length: 4 }, (_, i) => simulate(before, i, bit, outcome)).flat();
  const b = Array.from({ length: 4 }, (_, i) => simulate(after, i, bit, outcome)).flat();
  const anchor = a.findIndex((v) => Math.hypot(...v) > 1e-10);
  if (anchor < 0) {
    assert.ok(b.every((v) => Math.hypot(...v) < 1e-10));
    return;
  }
  const x = a[anchor]!,
    y = b[anchor]!,
    den = y[0] * y[0] + y[1] * y[1];
  assert.ok(den > 1e-20);
  const g = cmul(x, [y[0] / den, -y[1] / den]);
  assert.ok(Math.abs(Math.hypot(...g) - 1) < 1e-10);
  for (const [i, v] of b.entries()) {
    const w = cmul(g, v);
    assert.ok(Math.hypot(w[0] - a[i]![0], w[1] - a[i]![1]) < 1e-9);
  }
}
test('40 seeded logical contexts match dense unitary columns for each classical outcome', () => {
  let seed = 261136028;
  const draw = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let k = 0; k < 40; k++) {
    const ops: QSinkOperation[] = [corr(k % 2 === 0 ? 1 : -1)];
    if (k % 3 === 0)
      ops.push(gate('blockH', 'h', [0], 2), gate('blockS', k % 2 === 0 ? 's' : 'sdg'));
    for (let j = 0; j < 6; j++) {
      const value = draw() % 6;
      ops.push(
        value === 0
          ? gate('g' + j, 'cx', [0, 1])
          : value === 1
            ? gate('g' + j, 'cx', [1, 0])
            : gate('g' + j, (['s', 't', 'x', 'h'] as const)[value - 2]!, [draw() % 2]),
      );
    }
    const r = compileConditionalCorrectionSinking({ ...base, operations: ops });
    for (const bit of [0, 1]) sameBranch(ops, r.rewrittenOperations, bit, null);
  }
});
test('destructive Z conditional correction removal preserves the full postselected Kraus columns', () => {
  const ops: QSinkOperation[] = [
    gate('entangle', 'cx', [1, 0]),
    corr(-1),
    { id: 'discard', kind: 'measure-z-discard', qubits: [0], cycles: 1 },
  ];
  const r = compileConditionalCorrectionSinking({ ...base, operations: ops });
  for (const bit of [0, 1])
    for (const outcome of [0, 1]) sameBranch(ops, r.rewrittenOperations, bit, outcome);
});
