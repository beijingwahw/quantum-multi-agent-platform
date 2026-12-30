import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { czzdPrimitiveIntegerPolynomial } from './czzd-primitive-integer-polynomial.js';
import type {
  certifyCzzdSturmTarskiQuery,
  CzzdSturmTarskiQueryRequest,
} from './czzd-exact-sturm-tarski-query.js';
export type CzzdSturmTarskiQueryReport = ReturnType<typeof certifyCzzdSturmTarskiQuery>;
/** Independent verification of a single-root sign: identify exact shared
 * roots by gcd; otherwise shrink the base-root interval until it contains
 * no query-polynomial roots, then evaluate a rational endpoint. This uses
 * ordinary root counts instead of the weighted P'Q Tarski sequence. */
export function verifyCzzdSingleRootTarskiQuery(
  input: CzzdSturmTarskiQueryRequest,
  claimed: CzzdSturmTarskiQueryReport,
  maxRefinements: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-single-algebraic-root-query-sign-by-gcd-and-root-segregation' as const;
  if (
    !Number.isSafeInteger(maxRefinements) ||
    maxRefinements < 1 ||
    maxRefinements > 2048 ||
    r.squareFreePolynomial.length < 2 ||
    r.squareFreePolynomial.length > 4 ||
    r.queryPolynomial.length < 1 ||
    r.queryPolynomial.length > 4 ||
    (r.queryEncoding !== undefined &&
      !['bounded-rational', 'primitive-integer'].includes(r.queryEncoding))
  )
    throw new RangeError('Invalid single-root query replay');
  const a = boundedComplexRational(r.maxRationalBits),
    integer = czzdPrimitiveIntegerPolynomial(r.maxRationalBits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    originalL = read(r.interval.left),
    originalR = read(r.interval.right),
    P = integer.fromRational(r.squareFreePolynomial.map(read), true),
    Q =
      r.queryEncoding === 'primitive-integer'
        ? integer.primitive(integer.parsePrimitive(r.queryPolynomial))
        : integer.fromRational(r.queryPolynomial.map(read), false),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  if (a.sub(originalR, originalL).n <= 0n || P.length < 2)
    throw new RangeError('Invalid query base or interval');
  function gcd(A: bigint[], B: bigint[]) {
    let u = A,
      v = B;
    while (v.length) {
      const rem = integer.remainder(u, v);
      u = v;
      v = rem;
    }
    return integer.primitive(u, true);
  }
  const squareFree = (x: bigint[]) =>
    x.length > 1
      ? integer.quotient(
          integer.primitive(x, true),
          gcd(integer.primitive(x, true), integer.derivative(x)),
        )
      : x;
  function chain(x: bigint[]) {
    if (x.length < 2) return [x];
    const c = [x, integer.derivative(x)];
    while (c.at(-1)!.length > 1) {
      const v = integer.remainder(c.at(-2)!, c.at(-1)!);
      if (v.length === 0) throw new Error('Square-free count chain ended early');
      c.push(v.map((a) => -a));
    }
    return c;
  }
  const limit = (f: bigint[], x: SignedRational) => {
      let p = f;
      while (p.length) {
        const s = integer.evaluateSign(p, x);
        if (s) return s;
        p = integer.derivative(p);
      }
      return 0;
    },
    variation = (c: bigint[][], x: SignedRational) => {
      let prev = 0,
        v = 0;
      for (const p of c) {
        const s = limit(p, x);
        if (s) {
          if (prev && s !== prev) v++;
          prev = s;
        }
      }
      return v;
    },
    count = (c: bigint[][], L: SignedRational, R: SignedRational) =>
      variation(c, L) - variation(c, R);
  if (gcd(P, integer.derivative(P)).length !== 1)
    throw new RangeError('Query base is not square-free');
  const pc = chain(P);
  if (count(pc, originalL, originalR) !== 1 || p.certificate.distinctRealRoots !== 1)
    return mismatch('not exactly one real base root');
  let sign: 'positive' | 'negative' | 'zero',
    L = originalL,
    R = originalR,
    refinements = 0;
  if (Q.length === 0) sign = 'zero';
  else {
    const shared = gcd(P, Q);
    if (shared.length > 1 && count(chain(shared), L, R) === 1) sign = 'zero';
    else {
      const qc = chain(squareFree(Q));
      for (;;) {
        if (count(qc, L, R) === 0) {
          const value = integer.evaluateSign(Q, R);
          if (value === 0) throw new Error('Root-free query interval endpoint is zero');
          sign = value > 0 ? 'positive' : 'negative';
          break;
        }
        if (refinements === maxRefinements)
          return { status: 'root-segregation-budget-exhausted' as const, scope, certificate: null };
        refinements++;
        const middle = a.scale(a.add(L, R), 1n, 2n);
        if (count(pc, L, middle) === 1) R = middle;
        else L = middle;
      }
    }
  }
  const sum = sign === 'positive' ? 1 : sign === 'negative' ? -1 : 0,
    digest = createHash('sha256').update(JSON.stringify(r)).digest('hex');
  if (
    p.certificate.modelDigest !== digest ||
    p.certificate.signAtSingleRoot !== sign ||
    p.certificate.signSum !== sum ||
    JSON.stringify([p.certificate.intervalConvention, p.certificate.rootApproximationNeeded]) !==
      JSON.stringify(['(left,right]', false])
  )
    return mismatch('claimed algebraic query sign differs from independent segregation');
  return {
    status: 'verified-single-algebraic-root-query-sign' as const,
    scope,
    certificate: {
      modelDigest: digest,
      sign,
      refinements,
      segregatedInterval: { left: serializeSignedRational(L), right: serializeSignedRational(R) },
      weightedRemainderWitnessIndependentlyEstablished: false as const,
    },
  };
}
