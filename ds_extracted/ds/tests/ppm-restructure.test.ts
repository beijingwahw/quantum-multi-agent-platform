import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  restructureCommutingPpm,
  verifyPpmRestructure,
  decodePpmOriginalOutcomes,
  type PpmRestructureRequest,
} from '../src/research/ppm-restructure.js';
const q: PpmRestructureRequest = {
  contextId: 'ppm',
  qubits: 3,
  generators: [
    { word: 'XXZ', sign: 1 },
    { word: 'XXI', sign: 1 },
  ],
};
test('commuting row replacement reduces support and inverse recovers all signs', () => {
  const r = restructureCommutingPpm(q);
  assert.equal(r.originalWeight, 5);
  assert.equal(r.finalWeight, 3);
  assert.deepEqual(r.generators, [
    { word: 'IIZ', sign: 1 },
    { word: 'XXI', sign: 1 },
  ]);
  assert.equal(verifyPpmRestructure(q, r), true);
  for (const a of [1, -1] as const)
    for (const b of [1, -1] as const)
      assert.deepEqual(decodePpmOriginalOutcomes(q, r, [(a * b) as 1 | -1, b]), [a, b]);
});
test('phase-aware product encodes XX*ZZ=-YY, even when additional support cancels', () => {
  const s: PpmRestructureRequest = {
    contextId: 'ppm',
    qubits: 5,
    generators: [
      { word: 'XXZZZ', sign: 1 },
      { word: 'ZZZZZ', sign: 1 },
    ],
  };
  const r = restructureCommutingPpm(s);
  assert.equal(r.generators[0]?.word, 'YYIII');
  assert.equal(r.generators[0]?.sign, -1);
  assert.equal(r.finalWeight, 7);
  assert.equal(verifyPpmRestructure(s, r), true);
  assert.equal(
    verifyPpmRestructure(s, { ...r, generators: [{ word: 'YYIII', sign: 1 }, r.generators[1]!] }),
    false,
  );
  assert.equal(verifyPpmRestructure(s, { ...r, inverseRows: ['10', '01'] }), false);
});
test('rejects anticommuting input, explicit bounded optimization and dependent generators preserve outcome relations', () => {
  assert.throws(
    () =>
      restructureCommutingPpm({
        contextId: 'bad',
        qubits: 1,
        generators: [
          { word: 'X', sign: 1 },
          { word: 'Z', sign: 1 },
        ],
      }),
    /Anticommuting/,
  );
  const limited = restructureCommutingPpm({ ...q, maxIterations: 0 });
  assert.equal(limited.budgetExhausted, true);
  assert.equal(limited.originalWeight, limited.finalWeight);
  const dependent: PpmRestructureRequest = {
    contextId: 'ppm',
    qubits: 1,
    generators: [
      { word: 'Z', sign: 1 },
      { word: 'Z', sign: -1 },
    ],
  };
  const r = restructureCommutingPpm(dependent);
  assert.deepEqual(r.generators[0], { word: 'I', sign: -1 });
  assert.deepEqual(decodePpmOriginalOutcomes(dependent, r, [-1, 1]), [-1, 1]);
  assert.throws(() => decodePpmOriginalOutcomes(dependent, r, [1, 1]), /inconsistent/);
});
type Complex = { re: number; im: number };
function jointProjector(
  generators: PpmRestructureRequest['generators'],
  outcomes: ReadonlyArray<1 | -1>,
): Complex[][] {
  const n = generators[0]!.word.length,
    d = 2 ** n;
  // Direct dense projector on every computational-basis input column,
  // using the single-qubit Pauli action rather than the row-operation code.
  return Array.from({ length: d }, (_, column) => {
    let state = Array.from({ length: d }, (_, i) => ({ re: i === column ? 1 : 0, im: 0 }));
    for (let j = 0; j < generators.length; j++) {
      const g = generators[j]!,
        next = state.map((a) => ({ re: a.re / 2, im: a.im / 2 }));
      for (let i = 0; i < d; i++) {
        let target = i,
          phase: Complex = { re: g.sign * outcomes[j]!, im: 0 };
        for (let q = 0; q < n; q++) {
          const p = g.word[q]!,
            bit = (i >> q) & 1;
          if (p === 'X' || p === 'Y') target ^= 1 << q;
          if (p === 'Z' && bit) {
            phase = { re: -phase.re, im: -phase.im };
          }
          if (p === 'Y') {
            const factor = bit ? -1 : 1;
            phase = { re: -phase.im * factor, im: phase.re * factor };
          }
        }
        const a = state[i]!,
          b = next[target]!;
        b.re += (phase.re * a.re - phase.im * a.im) / 2;
        b.im += (phase.re * a.im + phase.im * a.re) / 2;
      }
      state = next;
    }
    return state;
  });
}
test('independent dense projectors agree for every outcome, including signed dependencies', () => {
  let seed = 5152;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const words = ['III', 'XXI', 'ZZI', 'YYI', 'IIZ', 'XXZ', 'ZZZ', 'YYZ'];
  for (let fixture = 0; fixture < 28; fixture++) {
    const req: PpmRestructureRequest = {
      contextId: 'dense-' + fixture,
      qubits: 3,
      generators: Array.from({ length: 2 + rng(4) }, () => ({
        word: words[rng(words.length)]!,
        sign: rng(2) === 0 ? 1 : -1,
      })),
    };
    const report = restructureCommutingPpm(req),
      k = req.generators.length;
    assert.ok(verifyPpmRestructure(req, report));
    for (let bits = 0; bits < 2 ** k; bits++) {
      const a = Array.from({ length: k }, (_, i): 1 | -1 => (bits & (1 << i) ? -1 : 1));
      const b = report.forwardRows.map((s) =>
        [...s].reduce<number>((prod, bit, i) => (bit === '1' ? prod * a[i]! : prod), 1) === 1
          ? (1 as const)
          : (-1 as const),
      );
      const original = jointProjector(req.generators, a),
        changed = jointProjector(report.generators, b);
      let max = 0,
        nonzero = false;
      for (let col = 0; col < original.length; col++)
        for (let r = 0; r < original.length; r++) {
          const x = original[col]![r]!,
            y = changed[col]![r]!;
          max = Math.max(max, Math.abs(x.re - y.re), Math.abs(x.im - y.im));
          if (x.re !== 0 || x.im !== 0) nonzero = true;
        }
      assert.equal(max, 0);
      if (nonzero) assert.deepEqual(decodePpmOriginalOutcomes(req, report, b), a);
      else assert.throws(() => decodePpmOriginalOutcomes(req, report, b), /inconsistent/);
    }
  }
  const r = restructureCommutingPpm({ ...q, maxWork: 1 });
  assert.equal(r.budgetExhausted, true);
  assert.equal(r.searchWork, 0);
});
