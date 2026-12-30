import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  evaluateCzzdRationalTemplate,
  CzzdRationalTemplateRequest,
  CzzdRationalSpherePoint,
} from './czzd-rational-template.js';
export type CzzdRationalTemplateReport = ReturnType<typeof evaluateCzzdRationalTemplate>;
/** Independently evaluate the fixed Fig. 1 template by dense tensor-product
 * layer matrices and complete multiplication, not in-place wire updates. */
export function reconstructCzzdDenseMatrix(
  input: CzzdRationalTemplateRequest,
  maxReplayProducts: number,
  mode: 'scaled-base' | 'rationalized-C34',
) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(maxReplayProducts) ||
    maxReplayProducts < 1 ||
    maxReplayProducts > 100_000 ||
    r.q2XY.length !== 8 ||
    r.q3XY.length !== 5 ||
    r.q3Y.length !== 2 ||
    r.couplings.length !== 8 ||
    r.couplings.some((x) => x.length !== 3)
  )
    throw new RangeError('Invalid CZZD template replay');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    eq = (x: SignedRational, y: SignedRational) => x.n === y.n && x.d === y.d;
  const point = (p: CzzdRationalSpherePoint, k: number) => {
    if (p.numerators.length !== k) throw new RangeError('Invalid sphere dimension');
    const x = p.numerators.map(
      (n) => a.pc({ realNumerator: n, imaginaryNumerator: '0', denominator: p.denominator }).re,
    );
    if (
      !eq(
        x.reduce((z, v) => a.add(z, a.mul(v, v)), zero),
        one,
      )
    )
      throw new RangeError('Unnormalized sphere point');
    return x;
  };
  type Matrix = GaussianRational[][];
  const matrix = (x: readonly SignedRational[]): Matrix => [
    [
      { re: x[0]!, im: x[3]! },
      { re: x[2]!, im: x[1]! },
    ],
    [
      { re: a.neg(x[2]!), im: x[1]! },
      { re: x[0]!, im: a.neg(x[3]!) },
    ],
  ];
  const general = (p: CzzdRationalSpherePoint) => matrix(point(p, 4)),
    xy = (p: CzzdRationalSpherePoint) => matrix([...point(p, 3), zero]),
    axis = (p: CzzdRationalSpherePoint, k: 'Y' | 'Z') => {
      const [c, s] = point(p, 2);
      return matrix(k === 'Y' ? [c!, zero, s!, zero] : [c!, zero, zero, s!]);
    };
  const I = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? a.one : a.zero)),
    );
  let products = 0;
  class Budget extends Error {}
  const mul = (A: Matrix, B: Matrix): Matrix =>
    A.map((row) =>
      Array.from({ length: B[0]!.length }, (_, j) =>
        row.reduce((sum, x, k) => {
          if (products === maxReplayProducts) throw new Budget();
          products++;
          return a.cadd(sum, a.cmul(x, B[k]![j]!));
        }, a.zero),
      ),
    );
  const tensor = (A: Matrix, B: Matrix): Matrix =>
    A.flatMap((row) =>
      B.map((b) =>
        row.flatMap((x) =>
          b.map((y) => {
            if (products === maxReplayProducts) throw new Budget();
            products++;
            return a.cmul(x, y);
          }),
        ),
      ),
    );
  let M = I(8),
    active = 0;
  try {
    const G = matrix([a.f(1n, 2n), a.f(-1n, 2n), a.f(-1n, 2n), a.f(1n, 2n)]),
      q1 = [
        general(r.q1Initial),
        I(2),
        I(2),
        G,
        I(2),
        G,
        I(2),
        I(2),
        mul(axis(r.q1FinalY, 'Y'), axis(r.q1FinalZ, 'Z')),
      ],
      q2 = [...r.q2XY.map(xy), general(r.q2Final)],
      q3 = [
        ...r.q3XY.map(xy),
        general(r.q3K5),
        ...r.q3Y.map((x) => axis(x, 'Y')),
        general(r.q3Final),
      ];
    for (let k = 0; k < 9; k++) {
      M = mul(tensor(tensor(q1[k]!, q2[k]!), q3[k]!), M);
      if (k === 8) break;
      const phases = r.couplings[k]!.map((x, i) => {
        const off = (k === 2 && i === 1) || (k === 6 && i === 0),
          quarter = k === 5 && i === 0;
        if (off || quarter) {
          if (x !== null) throw new RangeError('Fixed coupling override');
          return { re: one, im: quarter && mode === 'scaled-base' ? one : zero };
        }
        if (x === null) throw new RangeError('Missing adjustable coupling');
        const [c, s] = point(x, 2);
        if (s!.n !== 0n) active++;
        return { re: c!, im: s! };
      });
      const D = I(8);
      for (let row = 0; row < 8; row++) {
        const q = [(row >> 2) & 1, (row >> 1) & 1, row & 1],
          signs = [q[0] === q[1], q[0] === q[2], q[1] === q[2]];
        D[row]![row] = phases.reduce((z, x, i) => {
          if (products === maxReplayProducts) throw new Budget();
          products++;
          return a.cmul(z, signs[i] ? x : a.conj(x));
        }, a.one);
        if (k === 5 && mode === 'rationalized-C34') {
          if (products === maxReplayProducts) throw new Budget();
          products++;
          const middle = q[1]!,
            first = q[0]!;
          D[row]![row] = a.cmul(
            D[row]![row]!,
            middle === 0 ? a.one : { re: zero, im: first === 0 ? a.f(-1n) : one },
          );
        }
      }
      M = mul(D, M);
    }
  } catch (e) {
    if (e instanceof Budget) return null;
    throw e;
  }
  return { matrixRows: M.map((row) => row.map(a.serialize)), active, products };
}
/** Verify the original scaled base template. */
export function verifyCzzdRationalTemplate(
  input: CzzdRationalTemplateRequest,
  claimed: CzzdRationalTemplateReport,
  maxReplayProducts: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-dense-tensor-product-exact-CZZD-template-replay' as const;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  const replay = reconstructCzzdDenseMatrix(r, maxReplayProducts, 'scaled-base');
  if (replay === null)
    return { status: 'replay-product-budget-exhausted' as const, scope, certificate: null };
  const { matrixRows, active, products } = replay,
    expected = {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      matrixDigest: createHash('sha256').update(JSON.stringify(matrixRows)).digest('hex'),
      basisOrder: 'q1-most-significant-q3-least-significant',
      parallelLayers: 8,
      localLayers: 9,
      adjustableRealDimension: 63,
      activeVariablePairs: active,
      globalScale: '1/sqrt(2)',
      unscaledMatrix: matrixRows,
      scaledGramExactlyTwiceIdentity: true,
      globalPhaseRetained: true,
      universalParameterSynthesisEstablished: false,
      hardwareTimingEstablished: false,
    };
  if (JSON.stringify(p.certificate) !== JSON.stringify(expected))
    return mismatch('claimed matrix or fixed template metadata differs from dense replay');
  return {
    status: 'verified-exact-rational-template' as const,
    scope,
    certificate: {
      modelDigest: expected.modelDigest,
      matrixDigest: expected.matrixDigest,
      products,
      universalParameterSynthesisEstablished: false as const,
      hardwareTimingEstablished: false as const,
    },
  };
}
