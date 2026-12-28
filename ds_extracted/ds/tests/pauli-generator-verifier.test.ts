import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  verifyPauliGeneratorCircuits,
  selectVerifiedPauliCompilerCandidate,
  type RationalPauliRotation,
  type PauliGeneratorVerificationRequest,
} from '../src/research/pauli-generator-verifier.js';
const gate = (pauli: string, c: number, s: number, d = 1): RationalPauliRotation => ({
  pauli,
  cosineNumerator: c,
  sineNumerator: s,
  denominator: d,
});
const request: PauliGeneratorVerificationRequest = {
  contextId: 'circuit',
  qubits: 1,
  reference: [],
  candidate: [],
  toleranceNumerator: 0,
  toleranceDenominator: 1,
};
function interval(r: ReturnType<typeof verifyPauliGeneratorCircuits>) {
  return [
    Number(BigInt(r.lowerNumerator)) / Number(BigInt(r.denominator)),
    Number(BigInt(r.upperNumerator)) / Number(BigInt(r.denominator)),
  ];
}
function includes(r: ReturnType<typeof verifyPauliGeneratorCircuits>, infidelity: number) {
  const [l, h] = interval(r);
  assert.ok(
    l! <= infidelity + 1e-14 && h! >= infidelity - 1e-14,
    JSON.stringify({ l, h, infidelity }),
  );
}
test('exact inverse and Pauli sign cancellation accept zero tolerance including global phase', () => {
  const r = verifyPauliGeneratorCircuits({
    ...request,
    reference: [gate('X', 0, 1), gate('X', 0, -1)],
    candidate: [gate('I', -1, 0)],
  });
  assert.equal(r.status, 'accepted');
  assert.deepEqual(interval(r), [0, 0]);
  const sign = verifyPauliGeneratorCircuits({ ...request, candidate: [gate('Y', -1, 0)] });
  assert.equal(sign.status, 'rejected');
  includes(sign, 1);
});
test('rational one-axis rotation has analytically known process infidelity', () => {
  const q = {
    ...request,
    candidate: [gate('Z', 3, 4, 5)],
    toleranceNumerator: 1,
    toleranceDenominator: 5,
  };
  const r = verifyPauliGeneratorCircuits(q);
  includes(r, 0.2);
  // Exactly at boundary, rounded intervals cannot falsely accept.
  assert.notEqual(r.status, 'rejected');
  const pass = verifyPauliGeneratorCircuits({
    ...q,
    toleranceNumerator: 201,
    toleranceDenominator: 1000,
  });
  assert.equal(pass.status, 'accepted');
  const reject = verifyPauliGeneratorCircuits({
    ...q,
    toleranceNumerator: 199,
    toleranceDenominator: 1000,
  });
  assert.equal(reject.status, 'rejected');
});
test('pruning charges omitted mass and exhausted work never certifies equivalence', () => {
  const circuit = [gate('X', 3, 4, 5), gate('Z', 5, 12, 13), gate('Y', 8, 15, 17)];
  const q = { ...request, reference: circuit, candidate: circuit, maxTerms: 1 };
  const r = verifyPauliGeneratorCircuits(q);
  includes(r, 0);
  assert.equal(r.status, 'inconclusive');
  assert.ok(r.generators.some((g) => BigInt(g.referenceErrorGridUnits) > 0n));
  const bounded = verifyPauliGeneratorCircuits({ ...q, maxWork: 1 });
  assert.equal(bounded.reason, 'budget-exhausted');
  assert.equal(bounded.status, 'inconclusive');
  assert.deepEqual(interval(bounded), [0, 1]);
  assert.throws(
    () => verifyPauliGeneratorCircuits({ ...q, candidate: [gate('X', 1, 1)] }),
    /unit norm/,
  );
  assert.throws(
    () => verifyPauliGeneratorCircuits({ ...q, candidate: [gate('XY', 0, 1)] }),
    /Invalid Pauli rotation axis/,
  );
});
interface Complex {
  re: number;
  im: number;
}
type Matrix = Complex[][];
const c = (re: number, im = 0): Complex => ({ re, im });
const add = (a: Complex, b: Complex) => c(a.re + b.re, a.im + b.im);
const mul = (a: Complex, b: Complex) => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const conj = (a: Complex) => c(a.re, -a.im);
const mats: Record<string, Matrix> = {
  I: [
    [c(1), c(0)],
    [c(0), c(1)],
  ],
  X: [
    [c(0), c(1)],
    [c(1), c(0)],
  ],
  Y: [
    [c(0), c(0, -1)],
    [c(0, 1), c(0)],
  ],
  Z: [
    [c(1), c(0)],
    [c(0), c(-1)],
  ],
};
const matrix = (d: number, f: (i: number, j: number) => Complex): Matrix =>
  Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => f(i, j)));
function multiply(a: Matrix, b: Matrix) {
  return matrix(a.length, (i, j) => a[i]!.reduce((sum, x, k) => add(sum, mul(x, b[k]![j]!)), c(0)));
}
function pauli(word: string) {
  let result: Matrix = [[c(1)]];
  for (const char of word) {
    const a = result,
      b = mats[char]!;
    result = matrix(a.length * 2, (i, j) => mul(a[i >> 1]![j >> 1]!, b[i % 2]![j % 2]!));
  }
  return result;
}
function unitary(n: number, circuit: readonly RationalPauliRotation[]) {
  const d = 2 ** n;
  let u = matrix(d, (i, j) => c(i === j ? 1 : 0));
  for (const g of circuit) {
    const theta = Math.atan2(g.sineNumerator, g.cosineNumerator),
      p = pauli(g.pauli),
      r = matrix(d, (i, j) =>
        add(c(i === j ? Math.cos(theta / 2) : 0), mul(c(0, -Math.sin(theta / 2)), p[i]![j]!)),
      );
    u = multiply(r, u);
  }
  return u;
}
function infidelity(
  n: number,
  a: readonly RationalPauliRotation[],
  b: readonly RationalPauliRotation[],
) {
  const u = unitary(n, a),
    v = unitary(n, b);
  let trace = c(0);
  for (let i = 0; i < u.length; i++)
    for (let j = 0; j < u.length; j++) trace = add(trace, mul(conj(u[i]![j]!), v[i]![j]!));
  return 1 - (trace.re ** 2 + trace.im ** 2) / u.length ** 2;
}
test('seeded one and two qubit circuit pairs cross-check independent dense unitary traces', () => {
  let seed = 1234;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const pairs = [
    [0, 1, 1],
    [3, 4, 5],
    [5, -12, 13],
    [8, 15, 17],
    [-1, 0, 1],
  ];
  for (let i = 0; i < 48; i++) {
    const n = 1 + rng(2);
    const circ = () =>
      Array.from({ length: 1 + rng(6) }, () => {
        const word = Array.from({ length: n }, () => 'IXYZ'[rng(4)]!).join(''),
          p = pairs[rng(pairs.length)]!;
        return gate(word, p[0]!, p[1]!, p[2]);
      });
    const a = circ(),
      b = circ(),
      truth = infidelity(n, a, b);
    for (const maxTerms of [1, 16]) {
      const r = verifyPauliGeneratorCircuits({
        ...request,
        qubits: n,
        reference: a,
        candidate: b,
        toleranceNumerator: 1,
        toleranceDenominator: 1,
        maxTerms,
      });
      includes(r, truth);
      assert.equal(r.generators.length, 2 * n);
    }
  }
});

test('Clifford+T eighth-turn coefficients are enclosed with exact sqrt brackets', () => {
  const q = {
    ...request,
    candidate: [{ pauli: 'Z', eighthTurns: 1 }],
    toleranceNumerator: 15,
    toleranceDenominator: 100,
  };
  const pass = verifyPauliGeneratorCircuits(q);
  includes(pass, Math.sin(Math.PI / 8) ** 2);
  assert.equal(pass.status, 'accepted');
  const fail = verifyPauliGeneratorCircuits({ ...q, toleranceNumerator: 14 });
  assert.equal(fail.status, 'rejected');
  const inverse = verifyPauliGeneratorCircuits({
    ...q,
    candidate: [
      { pauli: 'Y', eighthTurns: 1 },
      { pauli: 'Y', eighthTurns: -1 },
    ],
    toleranceNumerator: 1,
    toleranceDenominator: 1000000000,
  });
  includes(inverse, 0);
  assert.equal(inverse.status, 'accepted');
  assert.throws(
    () => verifyPauliGeneratorCircuits({ ...q, candidate: [{ pauli: 'Z', eighthTurns: 0.5 }] }),
    /eighth-turn/,
  );
});

test('compiler promotion only selects smaller candidates with process-error evidence in total budget', () => {
  const ref = [gate('X', 0, 1), gate('X', 0, -1), gate('Z', 0, 1)];
  const q = {
    ...request,
    reference: ref,
    candidates: [
      { id: 'wrong', rotations: [] },
      { id: 'right', rotations: [gate('Z', 0, 1)] },
    ],
  };
  const r = selectVerifiedPauliCompilerCandidate(q);
  assert.equal(r.selectedCandidateId, 'right');
  assert.equal(r.selectedRotationCount, 1);
  assert.equal(r.candidates[0]?.reason, 'not-within-tolerance');
  const bounded = selectVerifiedPauliCompilerCandidate({ ...q, maxWork: 1 });
  assert.equal(bounded.selectedCandidateId, null);
  assert.equal(bounded.candidates[1]?.reason, 'budget-exhausted');
  assert.throws(
    () =>
      selectVerifiedPauliCompilerCandidate({
        ...q,
        candidates: [q.candidates[0]!, q.candidates[0]!],
      }),
    /duplicate/,
  );
});
