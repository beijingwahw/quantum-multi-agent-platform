import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
/** Exact rational point on a sphere; denominator positive, numerators share it. */
export interface CzzdRationalSpherePoint {
  readonly numerators: readonly string[];
  readonly denominator: string;
}
export interface CzzdRationalTemplateRequest {
  readonly q1Initial: CzzdRationalSpherePoint;
  readonly q1FinalZ: CzzdRationalSpherePoint;
  readonly q1FinalY: CzzdRationalSpherePoint;
  readonly q2XY: readonly CzzdRationalSpherePoint[];
  readonly q2Final: CzzdRationalSpherePoint;
  readonly q3XY: readonly CzzdRationalSpherePoint[];
  readonly q3K5: CzzdRationalSpherePoint;
  readonly q3Y: readonly CzzdRationalSpherePoint[];
  readonly q3Final: CzzdRationalSpherePoint;
  /** Pair order 12,13,23. Null is required for A3 pair13, A6 pair12,
   * and A7 pair12; their fixed rotations are inserted by the compiler. */
  readonly couplings: ReadonlyArray<ReadonlyArray<CzzdRationalSpherePoint | null>>;
  readonly maxRationalBits: number;
}
/** Evaluate Fig. 1 of arXiv:2612.47042v1 on exact rational sphere points.
 * The single fixed pi/4 coupling introduces a common 1/sqrt(2) factor.
 * Store the full unscaled Gaussian-rational matrix M where W=M/sqrt(2),
 * including its global phase, and verify M^dagger M=2I. This is a witness
 * for supplied parameters, not a universal parameter-finding algorithm. */
export function evaluateCzzdRationalTemplate(input: CzzdRationalTemplateRequest) {
  const r = structuredClone(input),
    scope =
      'exact-rational-point-eight-layer-CZZD-Fig1-matrix-witness-not-universal-parameter-synthesis' as const;
  if (
    r.q2XY.length !== 8 ||
    r.q3XY.length !== 5 ||
    r.q3Y.length !== 2 ||
    r.couplings.length !== 8 ||
    r.couplings.some((x) => x.length !== 3)
  )
    throw new RangeError('Invalid exact CZZD template shape');
  const a = boundedComplexRational(r.maxRationalBits),
    z = a.f(0n),
    one = a.f(1n),
    eq = (x: SignedRational, y: SignedRational) => x.n === y.n && x.d === y.d;
  function point(p: CzzdRationalSpherePoint, k: number) {
    if (p.numerators.length !== k) throw new RangeError('Invalid CZZD sphere dimension');
    const coords = p.numerators.map(
      (n) => a.pc({ realNumerator: n, imaginaryNumerator: '0', denominator: p.denominator }).re,
    );
    if (
      !eq(
        coords.reduce((v, x) => a.add(v, a.mul(x, x)), z),
        one,
      )
    )
      throw new RangeError('CZZD sphere point is not exactly normalized');
    return coords;
  }
  const q = (u: readonly SignedRational[]) => {
    const [w, x, y, v] = u;
    return [
      [
        { re: w!, im: v! },
        { re: y!, im: x! },
      ],
      [
        { re: a.neg(y!), im: x! },
        { re: w!, im: a.neg(v!) },
      ],
    ];
  };
  const general = (p: CzzdRationalSpherePoint) => q(point(p, 4)),
    xy = (p: CzzdRationalSpherePoint) => q([...point(p, 3), z]),
    pauli = (p: CzzdRationalSpherePoint, axis: 'Y' | 'Z') => {
      const [c, s] = point(p, 2);
      return q(axis === 'Y' ? [c!, z, s!, z] : [c!, z, z, s!]);
    };
  const fixed = q([a.f(1n, 2n), a.f(-1n, 2n), a.f(-1n, 2n), a.f(1n, 2n)]),
    pairs = [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const;
  const M = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => (i === j ? a.one : a.zero)),
  );
  const bit = (i: number, w: number) => (i >> (2 - w)) & 1;
  function local(wire: number, U: GaussianRational[][]) {
    const before = M.map((row) => [...row]);
    for (let row = 0; row < 8; row++) {
      const base = row & ~(1 << (2 - wire)),
        j = bit(row, wire);
      for (let col = 0; col < 8; col++)
        M[row]![col] = a.cadd(
          a.cmul(U[j]![0]!, before[base]![col]!),
          a.cmul(U[j]![1]!, before[base | (1 << (2 - wire))]![col]!),
        );
    }
  }
  let activeVariablePairs = 0;
  const q2 = r.q2XY.map(xy),
    q3 = r.q3XY.map(xy),
    q3Y = r.q3Y.map((x) => pauli(x, 'Y'));
  for (let k = 0; k <= 8; k++) {
    if (k === 0) local(0, general(r.q1Initial));
    else if (k === 3 || k === 5) local(0, fixed);
    else if (k === 8) {
      local(0, pauli(r.q1FinalZ, 'Z'));
      local(0, pauli(r.q1FinalY, 'Y'));
    }
    local(1, k === 8 ? general(r.q2Final) : q2[k]!);
    local(2, k < 5 ? q3[k]! : k === 5 ? general(r.q3K5) : k < 8 ? q3Y[k - 6]! : general(r.q3Final));
    if (k === 8) break;
    const angles = r.couplings[k]!.map((p, j) => {
      const off = (k === 2 && j === 1) || (k === 6 && j === 0),
        quarter = k === 5 && j === 0;
      if (off || quarter) {
        if (p !== null) throw new RangeError('Fixed CZZD coupling cannot be overridden');
        return [one, quarter ? one : z];
      }
      if (p === null) throw new RangeError('Missing variable CZZD coupling');
      const v = point(p, 2);
      if (v[1]!.n !== 0n) activeVariablePairs++;
      return v;
    });
    for (let row = 0; row < 8; row++) {
      let phase = a.one;
      for (const [j, [u, v]] of pairs.entries()) {
        const [c, s] = angles[j]!;
        phase = a.cmul(phase, { re: c!, im: bit(row, u) === bit(row, v) ? s! : a.neg(s!) });
      }
      for (let col = 0; col < 8; col++) M[row]![col] = a.cmul(phase, M[row]![col]!);
    }
  }
  for (let u = 0; u < 8; u++)
    for (let v = 0; v < 8; v++) {
      const x = a.dot(
        M.map((row) => row[u]!),
        M.map((row) => row[v]!),
      );
      if (!eq(x.re, a.f(u === v ? 2n : 0n)) || x.im.n !== 0n)
        throw new Error('Exact CZZD scaled Gram invariant failed');
    }
  const matrix = M.map((row) => row.map(a.serialize));
  return {
    status: 'evaluated-exact-rational-template' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      matrixDigest: createHash('sha256').update(JSON.stringify(matrix)).digest('hex'),
      basisOrder: 'q1-most-significant-q3-least-significant' as const,
      parallelLayers: 8,
      localLayers: 9,
      adjustableRealDimension: 63,
      activeVariablePairs,
      globalScale: '1/sqrt(2)' as const,
      unscaledMatrix: matrix,
      scaledGramExactlyTwiceIdentity: true as const,
      globalPhaseRetained: true as const,
      universalParameterSynthesisEstablished: false as const,
      hardwareTimingEstablished: false as const,
    },
  };
}
