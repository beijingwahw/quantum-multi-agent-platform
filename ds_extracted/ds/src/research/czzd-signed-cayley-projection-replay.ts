import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import { auditCzzdExactRationalSU8 } from './czzd-exact-rational-target.js';
import type {
  projectCzzdSignedCayleyToSU8,
  CzzdSignedCayleyProjectionRequest,
} from './czzd-signed-cayley-projection.js';
export type CzzdSignedCayleyProjectionReport = ReturnType<typeof projectCzzdSignedCayleyToSU8>;
/** Independent signed Cayley replay via division-free subset determinant
 * census and the combined system B X=A†, B=A†A-A+A†. This avoids forming
 * either of the producer's two inverses. Solve by forward elimination and
 * backward substitution, then form P'=D(2AX-I). */
export function verifyCzzdSignedCayleyProjection(
  input: CzzdSignedCayleyProjectionRequest,
  claimed: CzzdSignedCayleyProjectionReport,
  maxDeterminantTransitions: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-combined-linear-system-and-subset-determinant-signed-Cayley-replay' as const;
  if (
    r.approximation.length !== 8 ||
    r.approximation.some((x) => x.length !== 8) ||
    !Number.isSafeInteger(maxDeterminantTransitions) ||
    maxDeterminantTransitions < 1 ||
    maxDeterminantTransitions > 100_000
  )
    throw new RangeError('Invalid signed Cayley replay bounds');
  const a = boundedComplexRational(r.maxRationalBits),
    C = r.approximation.map((row) => row.map(a.pc)),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  type Matrix = GaussianRational[][];
  const zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n,
    sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n)),
    div = (x: GaussianRational, y: GaussianRational) => {
      const w = a.norm(y);
      if (w.n === 0n) throw new Error('Zero replay pivot');
      return a.cscale(a.cmul(x, a.conj(y)), w.d, w.n);
    },
    I = () =>
      Array.from({ length: 8 }, (_, i) =>
        Array.from({ length: 8 }, (_, j) => (i === j ? a.one : a.zero)),
      ),
    adjoint = (M: Matrix) => Array.from({ length: 8 }, (_, i) => M.map((row) => a.conj(row[i]!))),
    mul = (A: Matrix, B: Matrix) =>
      A.map((row) =>
        Array.from({ length: 8 }, (_, j) =>
          row.reduce((z, x, k) => a.cadd(z, a.cmul(x, B[k]![j]!)), a.zero),
        ),
      );
  let transitions = 0;
  class Budget extends Error {}
  function determinant(M: Matrix) {
    const n = M.length,
      dp = Array.from({ length: 2 ** n }, () => a.zero);
    dp[0] = a.one;
    for (let mask = 0; mask < 2 ** n - 1; mask++) {
      const row = mask.toString(2).replace(/0/g, '').length;
      for (let j = 0; j < n; j++)
        if (!(mask & (1 << j))) {
          if (transitions === maxDeterminantTransitions) throw new Budget();
          transitions++;
          const sign = (mask >> (j + 1)).toString(2).replace(/0/g, '').length % 2 === 0 ? 1n : -1n,
            next = mask | (1 << j);
          dp[next] = a.cadd(dp[next]!, a.cscale(a.cmul(dp[mask]!, M[row]![j]!), sign));
        }
    }
    return dp.at(-1)!;
  }
  function solve(B: Matrix, T: Matrix) {
    const A = B.map((row, i) => [...row, ...T[i]!]);
    for (let k = 0; k < 8; k++) {
      const j = A.findIndex((row, i) => i >= k && !zero(row[k]!));
      if (j < 0) throw new Error('Combined system singular');
      if (j !== k) [A[k], A[j]] = [A[j]!, A[k]!];
      const pivot = A[k]![k]!;
      for (let i = k + 1; i < 8; i++) {
        const f = div(A[i]![k]!, pivot);
        for (let t = k + 1; t < 16; t++) A[i]![t] = sub(A[i]![t]!, a.cmul(f, A[k]![t]!));
        A[i]![k] = a.zero;
      }
    }
    const X = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => a.zero));
    for (let i = 7; i >= 0; i--)
      for (let j = 0; j < 8; j++) {
        let z = A[i]![j + 8]!;
        for (let k = i + 1; k < 8; k++) z = sub(z, a.cmul(A[i]![k]!, X[k]![j]!));
        X[i]![j] = div(z, A[i]![i]!);
      }
    return X;
  }
  const signs: number[] = [],
    signWitnesses: Array<{
      size: number;
      positiveMinorSquared: ReturnType<typeof serializeSignedRational>;
      negativeMinorSquared: ReturnType<typeof serializeSignedRational>;
      chosenSign: number;
    }> = [];
  let previous = a.f(1n);
  try {
    for (let k = 1; k <= 8; k++) {
      const matrix = (sgn: number) =>
          Array.from({ length: k }, (_, i) =>
            Array.from({ length: k }, (_, j) =>
              a.cadd(
                i === j ? a.one : a.zero,
                a.cscale(C[i]![j]!, BigInt(i === k - 1 ? sgn : signs[i]!)),
              ),
            ),
          ),
        positive = a.norm(determinant(matrix(1))),
        negative = a.norm(determinant(matrix(-1))),
        s = a.sub(positive, negative).n >= 0n ? 1 : -1,
        chosen = s === 1 ? positive : negative;
      if (a.sub(chosen, previous).n < 0n) return mismatch('greedy determinant magnitude decreases');
      previous = chosen;
      signs.push(s);
      signWitnesses.push({
        size: k,
        positiveMinorSquared: serializeSignedRational(positive),
        negativeMinorSquared: serializeSignedRational(negative),
        chosenSign: s,
      });
    }
    const J = I(),
      A = C.map((row, i) => row.map((x, j) => a.cadd(J[i]![j]!, a.cscale(x, BigInt(signs[i]!))))),
      AH = adjoint(A),
      B = mul(AH, A).map((row, i) => row.map((x, j) => a.cadd(sub(x, A[i]![j]!), AH[i]![j]!))),
      X = solve(B, AH),
      P = mul(A, X).map((row, i) =>
        row.map((x, j) => a.cscale(sub(a.cscale(x, 2n), J[i]![j]!), BigInt(signs[i]!))),
      );
    const d = determinant(P),
      U = P.map((row) => row.map((x, j) => (j === 7 ? a.cmul(x, a.conj(d)) : x))),
      matrix = U.map((row) => row.map(a.serialize)),
      audit = auditCzzdExactRationalSU8(matrix, r.maxRationalBits);
    if (audit.status !== 'certified-exact-SU8')
      return mismatch('reconstructed matrix fails exact SU8');
    let E = a.f(0n);
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++) E = a.add(E, a.norm(sub(U[i]![j]!, C[i]![j]!)));
    const expected = {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      matrix,
      projectedMatrixDigest: audit.certificate.targetDigest,
      signs,
      signWitnesses,
      finalSignedMinorSquared: serializeSignedRational(previous),
      determinantBeforeCorrection: a.serialize(d),
      frobeniusSquaredToInput: serializeSignedRational(E),
      exactSpecialUnitary: true,
      modularRegularityEstablished: false,
      externalTargetDistanceEstablished: false,
      universalParameterSynthesisEstablished: false,
    };
    if (JSON.stringify(p.certificate) !== JSON.stringify(expected))
      return mismatch(
        'signed Cayley matrix, signs or displacement differs from combined-system replay',
      );
    return {
      status: 'verified-exact-signed-Cayley-projection' as const,
      scope,
      certificate: {
        modelDigest: expected.modelDigest,
        projectedMatrixDigest: expected.projectedMatrixDigest,
        determinantTransitions: transitions,
        externalTargetDistanceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Budget)
      return { status: 'determinant-replay-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
