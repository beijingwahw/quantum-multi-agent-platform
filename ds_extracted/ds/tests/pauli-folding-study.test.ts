import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluatePauliFoldingStudy,
  type PauliFoldingRequest,
  type FoldingPauliRotation,
} from '../src/research/pauli-folding-study.js';
const close = (actual: number, expected: number, tol = 1e-10) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} != ${expected}`);
const single: PauliFoldingRequest = {
  contextId: 'biased-single',
  initialBasis: '0',
  p: 0.08,
  order: 2,
  rotations: [
    { pauli: 'X', angle: 0.73, faults: [{ pauli: 'Z', rate: 0.8 }] },
    {
      pauli: 'Y',
      angle: 1.12,
      faults: [
        { pauli: 'X', rate: 0.4 },
        { pauli: 'Z', rate: 0.3 },
      ],
    },
    { pauli: 'Z', angle: -0.61, faults: [{ pauli: 'Y', rate: 0.7 }] },
  ],
  observables: ['X', 'Y', 'Z'].map((pauli) => ({ id: pauli, terms: [{ pauli, weight: 1 }] })),
};
type V3 = [number, number, number];
function blochReference(
  gates: readonly FoldingPauliRotation[],
  scale: number,
  global: boolean,
  p: number,
  symmetric = false,
): V3 {
  let v: V3 = [0, 0, 1];
  function noise(g: FoldingPauliRotation, strength: number) {
    const before = v.slice() as V3;
    for (let i = 0; i < 3; i++) {
      let attenuation = 1;
      for (const fault of g.faults)
        if (fault.pauli !== 'I' && fault.pauli !== 'XYZ'[i])
          attenuation -= 2 * strength * fault.rate;
      v[i] = before[i]! * attenuation;
    }
  }
  function visit(g: FoldingPauliRotation, direction: number) {
    if (symmetric) noise(g, p / 2);
    const [x, y, z] = v,
      a = g.angle * direction,
      c = Math.cos(a),
      s = Math.sin(a);
    v =
      g.pauli === 'X'
        ? [x, c * y - s * z, s * y + c * z]
        : g.pauli === 'Y'
          ? [c * x + s * z, y, -s * x + c * z]
          : [c * x - s * y, s * x + c * y, z];
    noise(g, symmetric ? p / 2 : p);
  }
  if (global) {
    for (let i = 0; i < scale; i++) {
      if (i % 2 === 0) for (const g of gates) visit(g, 1);
      else for (const g of [...gates].reverse()) visit(g, -1);
    }
  } else for (const g of gates) for (let i = 0; i < scale; i++) visit(g, i % 2 === 0 ? 1 : -1);
  return v;
}
test('complete odd-fold finite noise agrees with direct Rodrigues Bloch reference', () => {
  const r = evaluatePauliFoldingStudy(single);
  assert.deepEqual(r.factors, [1, 3, 5]);
  r.weights.forEach((x, i) => close(x, [15 / 8, -10 / 8, 3 / 8][i]!));
  for (const [i, result] of r.results.entries()) {
    const ideal = blochReference(single.rotations, 1, false, 0)[i]!;
    const local = [1, 3, 5].reduce(
      (sum, s, j) =>
        sum +
        [15 / 8, -10 / 8, 3 / 8][j]! * blochReference(single.rotations, s, false, single.p)[i]!,
      0,
    );
    const global = [1, 3, 5].reduce(
      (sum, s, j) =>
        sum +
        [15 / 8, -10 / 8, 3 / 8][j]! * blochReference(single.rotations, s, true, single.p)[i]!,
      0,
    );
    close(result.ideal, ideal);
    close(result.localEstimate, local);
    close(result.globalEstimate, global);
  }
});
test('linear residual shared and three-fold quadratic displacement independent of order >=2', () => {
  let nonzero = false;
  for (const order of [2, 3, 4] as const) {
    const r = evaluatePauliFoldingStudy({ ...single, order });
    for (const result of r.results) {
      close(result.globalLinearResidual, result.localLinearResidual, 1e-9);
      close(
        result.globalQuadraticResidual - result.localQuadraticResidual,
        result.foldingSusceptibility,
        1e-8,
      );
      if (Math.abs(result.foldingSusceptibility) > 0.01) nonzero = true;
    }
  }
  assert.ok(nonzero);
});
test('Clifford-only Pauli transfer yields zero susceptibility and noiseless folds preserve ideal state', () => {
  const r = evaluatePauliFoldingStudy({
    ...single,
    p: 0,
    rotations: single.rotations.map((g, i) => ({ ...g, angle: ((i + 1) * Math.PI) / 2 })),
  });
  for (const result of r.results) {
    close(result.localEstimate, result.ideal);
    close(result.globalEstimate, result.ideal);
    close(result.foldingSusceptibility, 0);
  }
});
test('two-qubit Pauli rotation creates entangled output with expected Pauli correlations', () => {
  const req: PauliFoldingRequest = {
    contextId: 'bell',
    initialBasis: '00',
    p: 0,
    order: 2,
    rotations: [{ pauli: 'XX', angle: Math.PI / 2, faults: [] }],
    observables: ['ZZ', 'ZI', 'XY', 'YX', 'II'].map((pauli) => ({
      id: pauli,
      terms: [{ pauli, weight: 1 }],
    })),
  };
  const report = evaluatePauliFoldingStudy(req);
  for (const [i, result] of report.results.entries()) {
    close(result.ideal, [1, 0, -1, -1, 1][i]!);
    close(result.localBias, 0);
    close(result.globalBias, 0);
  }
});
test('rejects unphysical declared fault weights, malformed wires and bounded work exhaustion', () => {
  assert.throws(() => evaluatePauliFoldingStudy({ ...single, maxWork: 1 }), /work budget/);
  assert.throws(
    () =>
      evaluatePauliFoldingStudy({
        ...single,
        rotations: [
          {
            pauli: 'X',
            angle: 0,
            faults: [
              { pauli: 'Z', rate: 0.6 },
              { pauli: 'Y', rate: 0.6 },
            ],
          },
        ],
      }),
    /exceed one/,
  );
  assert.throws(() => evaluatePauliFoldingStudy({ ...single, initialBasis: '00' }), /Pauli word/);
  assert.throws(() => evaluatePauliFoldingStudy({ ...single, p: -1 }), /context/);
});

test('synthetic weighted observable exposes cancellation hiding a worsened component', () => {
  const r = evaluatePauliFoldingStudy({
    ...single,
    observables: [
      {
        id: 'aggregate',
        terms: [
          { pauli: 'X', weight: 1 },
          { pauli: 'Z', weight: 10 },
        ],
      },
    ],
  });
  const a = r.results[0]!;
  assert.ok(Math.abs(a.globalBias) < Math.abs(a.localBias));
  assert.ok(Math.abs(a.terms[1]!.globalBias) > Math.abs(a.terms[1]!.localBias));
  assert.equal(a.aggregateMasksWorsenedTerm, true);
  close(
    a.globalBias,
    a.terms.reduce((s, t) => s + t.globalBias, 0),
  );
});

// Independent pure-state enumeration: no Pauli transfer table or polynomial
// recurrence is used. Each post-gate fault history contributes its probability.
type Complex = readonly [number, number];
function applyPauli(vector: readonly Complex[], word: string): Complex[] {
  const out: Complex[] = Array.from({ length: vector.length }, () => [0, 0]);
  for (let state = 0; state < vector.length; state++) {
    let target = state,
      phase: Complex = [1, 0];
    for (let j = 0; j < word.length; j++) {
      const bit = (state >>> j) & 1,
        op = word[j]!;
      if (op === 'X' || op === 'Y') target ^= 1 << j;
      if (op === 'Z' && bit) phase = [-phase[0], -phase[1]];
      if (op === 'Y') phase = bit ? [phase[1], -phase[0]] : [-phase[1], phase[0]];
    }
    const [x, y] = vector[state]!;
    out[target] = [x * phase[0] - y * phase[1], x * phase[1] + y * phase[0]];
  }
  return out;
}
function enumerateHistories(
  gates: readonly FoldingPauliRotation[],
  scale: number,
  global: boolean,
  p: number,
  observable: string,
): number {
  const visits: Array<{ g: FoldingPauliRotation; sign: number }> = [];
  if (global)
    for (let pass = 0; pass < scale; pass++) {
      const direction = pass % 2 === 0;
      for (const g of direction ? gates : [...gates].reverse())
        visits.push({ g, sign: direction ? 1 : -1 });
    }
  else
    for (const g of gates)
      for (let pass = 0; pass < scale; pass++) visits.push({ g, sign: pass % 2 === 0 ? 1 : -1 });
  let value = 0;
  function walk(i: number, state: Complex[], prob: number) {
    if (i === visits.length) {
      const transformed = applyPauli(state, observable);
      value +=
        prob *
        state.reduce((sum, [x, y], j) => sum + x * transformed[j]![0] + y * transformed[j]![1], 0);
      return;
    }
    const { g, sign } = visits[i]!,
      a = (g.angle * sign) / 2,
      c = Math.cos(a),
      s = Math.sin(a);
    const acted = applyPauli(state, g.pauli);
    const rotated: Complex[] = state.map(([x, y], j) => [
      c * x + s * acted[j]![1],
      c * y - s * acted[j]![0],
    ]);
    walk(i + 1, rotated, prob * (1 - p * g.faults.reduce((sum, f) => sum + f.rate, 0)));
    for (const f of g.faults) walk(i + 1, applyPauli(rotated, f.pauli), prob * p * f.rate);
  }
  walk(
    0,
    [
      [1, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    1,
  );
  return value;
}
test('noisy noncommuting two-qubit rotations match exhaustive independent fault histories', () => {
  const req: PauliFoldingRequest = {
    contextId: 'two-qubit',
    initialBasis: '00',
    p: 0.12,
    order: 2,
    rotations: [
      { pauli: 'XX', angle: 0.74, faults: [{ pauli: 'ZI', rate: 0.8 }] },
      { pauli: 'ZI', angle: 0.93, faults: [{ pauli: 'IX', rate: 0.6 }] },
    ],
    observables: ['XX', 'XY', 'ZI'].map((pauli) => ({ id: pauli, terms: [{ pauli, weight: 1 }] })),
  };
  const r = evaluatePauliFoldingStudy(req);
  for (const result of r.results) {
    for (const global of [false, true]) {
      const estimate = r.factors.reduce(
        (sum, s, i) =>
          sum + r.weights[i]! * enumerateHistories(req.rotations, s, global, req.p, result.id),
        0,
      );
      close(global ? result.globalEstimate : result.localEstimate, estimate, 1e-9);
    }
  }
});

test('symmetric half-strength placement removes linear residual but retains quadratic folding displacement', () => {
  const post = evaluatePauliFoldingStudy(single);
  const sym = evaluatePauliFoldingStudy({ ...single, noisePlacement: 'symmetric-half-strength' });
  assert.notEqual(post.modelDigest, sym.modelDigest);
  assert.equal(post.noisePlacement, 'post');
  assert.equal(sym.noisePlacement, 'symmetric-half-strength');
  for (const [i, result] of sym.results.entries()) {
    close(result.localLinearResidual, 0);
    close(result.globalLinearResidual, 0);
    close(result.foldingSusceptibility, post.results[i]!.foldingSusceptibility);
    close(
      result.globalQuadraticResidual - result.localQuadraticResidual,
      result.foldingSusceptibility,
    );
    sym.factors.forEach((s, j) => {
      close(
        result.localNodeMeans[j]!,
        blochReference(single.rotations, s, false, single.p, true)[i]!,
      );
      close(
        result.globalNodeMeans[j]!,
        blochReference(single.rotations, s, true, single.p, true)[i]!,
      );
    });
  }
});

test('unsupported or null placement cannot silently default to post noise', () => {
  assert.throws(
    () => evaluatePauliFoldingStudy({ ...single, noisePlacement: 'unverified' as 'post' }),
    /placement/,
  );
  assert.throws(
    () => evaluatePauliFoldingStudy({ ...single, noisePlacement: null as unknown as 'post' }),
    /placement/,
  );
});
