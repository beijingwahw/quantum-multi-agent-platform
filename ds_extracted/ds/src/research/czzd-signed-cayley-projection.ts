import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
} from './bounded-complex-rational.js';
import { auditCzzdExactRationalSU8 } from './czzd-exact-rational-target.js';
export interface CzzdSignedCayleyProjectionRequest {
  readonly approximation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxRationalBits: number;
}
/** Exact finite signed Cayley projection inspired by arXiv:2612.47042v1
 * Appendix C.1.2. The greedy sign choice avoids singular I+D C using
 * row multilinearity, then a skew-Hermitian projection and determinant
 * correction produce exact SU(8). No modular residue regularity is asserted. */
export function projectCzzdSignedCayleyToSU8(input: CzzdSignedCayleyProjectionRequest) {
  const r = structuredClone(input),
    scope =
      'exact-signed-Cayley-Gaussian-rational-SU8-projection-not-modular-regularity-or-input-distance-theorem' as const;
  if (r.approximation.length !== 8 || r.approximation.some((x) => x.length !== 8))
    throw new RangeError('Cayley projection requires an 8 by 8 approximation');
  const a = boundedComplexRational(r.maxRationalBits),
    C = r.approximation.map((row) => row.map(a.pc));
  type Matrix = GaussianRational[][];
  const I = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => (i === j ? a.one : a.zero)),
      ),
    zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n,
    sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n)),
    div = (x: GaussianRational, y: GaussianRational) => {
      const w = a.norm(y);
      if (w.n === 0n) throw new Error('Zero Cayley pivot');
      return a.cscale(a.cmul(x, a.conj(y)), w.d, w.n);
    };
  function determinant(M: Matrix) {
    const A = M.map((row) => [...row]);
    let det = a.one;
    for (let k = 0; k < A.length; k++) {
      const j = A.findIndex((row, i) => i >= k && !zero(row[k]!));
      if (j < 0) return a.zero;
      if (j !== k) {
        [A[k], A[j]] = [A[j]!, A[k]!];
        det = a.cscale(det, -1n);
      }
      const p = A[k]![k]!;
      det = a.cmul(det, p);
      for (let i = k + 1; i < A.length; i++) {
        const f = div(A[i]![k]!, p);
        for (let t = k + 1; t < A.length; t++) A[i]![t] = sub(A[i]![t]!, a.cmul(f, A[k]![t]!));
        A[i]![k] = a.zero;
      }
    }
    return det;
  }
  function inverse(M: Matrix) {
    const n = M.length,
      A = M.map((row, i) => [...row, ...I(n)[i]!]);
    for (let k = 0; k < n; k++) {
      const j = A.findIndex((row, i) => i >= k && !zero(row[k]!));
      if (j < 0) throw new Error('Cayley inverse unexpectedly singular');
      if (j !== k) [A[k], A[j]] = [A[j]!, A[k]!];
      const p = A[k]![k]!;
      for (let t = 0; t < 2 * n; t++) A[k]![t] = div(A[k]![t]!, p);
      for (let i = 0; i < n; i++)
        if (i !== k) {
          const f = A[i]![k]!;
          for (let t = 0; t < 2 * n; t++) A[i]![t] = sub(A[i]![t]!, a.cmul(f, A[k]![t]!));
        }
    }
    return A.map((row) => row.slice(n));
  }
  const signs: number[] = [],
    signWitnesses: Array<{
      size: number;
      positiveMinorSquared: ReturnType<typeof serializeSignedRational>;
      negativeMinorSquared: ReturnType<typeof serializeSignedRational>;
      chosenSign: number;
    }> = [];
  let previous = a.f(1n);
  for (let k = 1; k <= 8; k++) {
    const matrix = (sign: number) =>
        Array.from({ length: k }, (_, i) =>
          Array.from({ length: k }, (_, j) =>
            a.cadd(
              i === j ? a.one : a.zero,
              a.cscale(C[i]![j]!, BigInt(i === k - 1 ? sign : signs[i]!)),
            ),
          ),
        ),
      plus = a.norm(determinant(matrix(1))),
      minus = a.norm(determinant(matrix(-1))),
      s = a.sub(plus, minus).n >= 0n ? 1 : -1,
      chosen = s === 1 ? plus : minus;
    if (a.sub(chosen, previous).n < 0n)
      throw new Error('Greedy signed-minor magnitude invariant failed');
    previous = chosen;
    signs.push(s);
    signWitnesses.push({
      size: k,
      positiveMinorSquared: serializeSignedRational(plus),
      negativeMinorSquared: serializeSignedRational(minus),
      chosenSign: s,
    });
  }
  const signed = C.map((row, i) => row.map((x) => a.cscale(x, BigInt(signs[i]!)))),
    J = I(8),
    inv = inverse(signed.map((row, i) => row.map((x, j) => a.cadd(J[i]![j]!, x)))),
    K = inv.map((row, i) => row.map((x, j) => sub(J[i]![j]!, a.cscale(x, 2n)))),
    omega = K.map((row, i) => row.map((x, j) => a.cscale(sub(x, a.conj(K[j]![i]!)), 1n, 2n)));
  const P = inverse(omega.map((row, i) => row.map((x, j) => sub(J[i]![j]!, x)))).map((row, i) =>
    row.map((x, j) => a.cscale(sub(a.cscale(x, 2n), J[i]![j]!), BigInt(signs[i]!))),
  );
  const determinantBefore = determinant(P),
    detSquared = a.norm(determinantBefore);
  if (detSquared.n !== 1n || detSquared.d !== 1n)
    throw new Error('Cayley projected unitary determinant norm invariant failed');
  const U = P.map((row) => row.map((x, j) => (j === 7 ? a.cmul(x, a.conj(determinantBefore)) : x))),
    matrix = U.map((row) => row.map(a.serialize)),
    audit = auditCzzdExactRationalSU8(matrix, r.maxRationalBits);
  if (audit.status !== 'certified-exact-SU8')
    throw new Error('Exact signed Cayley SU8 audit failed');
  let E = a.f(0n);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) E = a.add(E, a.norm(sub(U[i]![j]!, C[i]![j]!)));
  return {
    status: 'projected-exact-rational-SU8' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      matrix,
      projectedMatrixDigest: audit.certificate.targetDigest,
      signs,
      signWitnesses,
      finalSignedMinorSquared: serializeSignedRational(previous),
      determinantBeforeCorrection: a.serialize(determinantBefore),
      frobeniusSquaredToInput: serializeSignedRational(E),
      exactSpecialUnitary: true as const,
      modularRegularityEstablished: false as const,
      externalTargetDistanceEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
