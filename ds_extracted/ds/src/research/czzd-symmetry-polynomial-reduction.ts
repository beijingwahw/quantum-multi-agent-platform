import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdSymmetryPolynomialReductionRequest {
  readonly balancedCubic: readonly Fraction[];
  readonly q: readonly Fraction[];
  readonly p0: readonly Fraction[];
  readonly p1: readonly Fraction[];
  readonly zStar: readonly Fraction[];
  readonly maxReductionSteps: number;
  readonly maxRationalBits: number;
}
/** Exact low-degree remainders of the actual symmetry polynomials modulo
 * the balanced affine cubic. These agree at every balanced root, reducing
 * interval dependency blow-up without changing the root sign. Each quotient
 * identity is checked before returning the remainder. */
export function reduceCzzdSymmetryPolynomialsModuloCubic(
  input: CzzdSymmetryPolynomialReductionRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-polynomial-quotient-identities-for-symmetry-sign-at-balanced-cubic-roots' as const;
  if (
    r.balancedCubic.length !== 4 ||
    r.q.length < 1 ||
    r.q.length > 5 ||
    r.p0.length < 1 ||
    r.p0.length > 37 ||
    r.p1.length < 1 ||
    r.p1.length > 35 ||
    r.zStar.length < 1 ||
    r.zStar.length > 73 ||
    !Number.isSafeInteger(r.maxReductionSteps) ||
    r.maxReductionSteps < 1 ||
    r.maxReductionSteps > 500
  )
    throw new RangeError('Invalid CZZD polynomial reduction request');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    trim = (x: SignedRational[]) => {
      while (x.at(-1)?.n === 0n) x.pop();
      return x;
    },
    B = trim(r.balancedCubic.map(read));
  if (B.length !== 4) throw new RangeError('Finite affine cubic leading coefficient required');
  const lc = B.at(-1)!,
    divide = (x: SignedRational) => (lc.n > 0n ? a.scale(x, lc.d, lc.n) : a.scale(x, -lc.d, -lc.n));
  let steps = 0;
  class Budget extends Error {}
  function reduce(p: readonly Fraction[]) {
    const original = trim(p.map(read)),
      work = [...original],
      quotient = Array.from({ length: Math.max(0, work.length - 3) }, () => zero);
    for (let k = quotient.length - 1; k >= 0; k--) {
      if (steps === r.maxReductionSteps) throw new Budget();
      steps++;
      const f = divide(work[k + 3]!);
      quotient[k] = f;
      for (let j = 0; j < 4; j++) work[k + j] = a.sub(work[k + j]!, a.mul(f, B[j]!));
      if (work[k + 3]!.n !== 0n)
        throw new Error('Exact CZZD symmetry polynomial cancellation failed');
    }
    const rem = trim(work.slice(0, 3)),
      Q = trim(quotient),
      reconstructed = Array.from(
        { length: Math.max(original.length, Q.length + 3, rem.length) },
        (_, i) => rem[i] ?? zero,
      );
    if (Q.length > 0)
      for (const [i, x] of Q.entries())
        for (const [j, y] of B.entries())
          reconstructed[i + j] = a.add(reconstructed[i + j]!, a.mul(x, y));
    if (
      JSON.stringify(trim(reconstructed).map(serializeSignedRational)) !==
      JSON.stringify(original.map(serializeSignedRational))
    )
      throw new Error('Exact symmetry quotient reconstruction failed');
    return {
      remainder: (rem.length ? rem : [zero]).map(serializeSignedRational),
      quotient: (Q.length ? Q : [zero]).map(serializeSignedRational),
    };
  }
  try {
    const q = reduce(r.q),
      p0 = reduce(r.p0),
      p1 = reduce(r.p1),
      zStar = reduce(r.zStar);
    return {
      status: 'reduced-exact-symmetry-polynomials-modulo-cubic' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
        q,
        p0,
        p1,
        zStar,
        reductionSteps: steps,
        allQuotientIdentitiesVerified: true as const,
        equalityOnlyAtBalancedCubicRoots: true as const,
        outputSymmetrySignEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Budget)
      return { status: 'reduction-budget-exhausted' as const, scope, certificate: null };
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'rational-reduction-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
