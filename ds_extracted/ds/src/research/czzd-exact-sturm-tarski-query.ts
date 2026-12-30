import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { czzdPrimitiveIntegerPolynomial } from './czzd-primitive-integer-polynomial.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdSturmTarskiQueryRequest {
  readonly squareFreePolynomial: readonly Fraction[];
  readonly queryPolynomial: readonly Fraction[];
  readonly queryEncoding?: 'bounded-rational' | 'primitive-integer';
  readonly interval: { readonly left: Fraction; readonly right: Fraction };
  readonly maxRationalBits: number;
}
/** Exact Sturm–Tarski sign sum on a half-open interval (left,right].
 * Use a signed primitive pseudo-remainder sequence of P and P'Q modulo P;
 * evaluate right-hand limiting signs at both endpoints, including zeros.
 * This avoids numerical root approximations and handles zero query values. */
export function certifyCzzdSturmTarskiQuery(input: CzzdSturmTarskiQueryRequest) {
  const r = structuredClone(input),
    scope = 'exact-fraction-free-Sturm-Tarski-query-on-half-open-rational-interval' as const;
  if (
    r.squareFreePolynomial.length < 2 ||
    r.squareFreePolynomial.length > 4 ||
    r.queryPolynomial.length < 1 ||
    r.queryPolynomial.length > 4 ||
    (r.queryEncoding !== undefined &&
      !['bounded-rational', 'primitive-integer'].includes(r.queryEncoding))
  )
    throw new RangeError('Invalid bounded Sturm-Tarski polynomial degree');
  const a = boundedComplexRational(r.maxRationalBits),
    integer = czzdPrimitiveIntegerPolynomial(r.maxRationalBits),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    L = read(r.interval.left),
    R = read(r.interval.right);
  if (a.sub(R, L).n <= 0n) throw new RangeError('Invalid Sturm-Tarski interval');
  const P = integer.fromRational(r.squareFreePolynomial.map(read), true),
    Q =
      r.queryEncoding === 'primitive-integer'
        ? integer.primitive(integer.parsePrimitive(r.queryPolynomial))
        : integer.fromRational(r.queryPolynomial.map(read), false);
  if (P.length < 2) throw new RangeError('Nonconstant square-free query base required');
  let u = P,
    v = integer.derivative(P);
  while (v.length) {
    const rem = integer.remainder(u, v);
    u = v;
    v = rem;
  }
  if (u.length !== 1) throw new RangeError('Sturm-Tarski base polynomial is not square-free');
  const derivative = integer.derivative(P),
    rightSign = (p: readonly bigint[], x: ReturnType<typeof read>) => {
      let poly = [...p];
      while (poly.length) {
        const sign = integer.evaluateSign(poly, x);
        if (sign !== 0) return sign;
        poly = integer.derivative(poly);
      }
      return 0;
    };
  function query(q: bigint[]) {
    const initial = integer.remainder(integer.multiply(derivative, q), P),
      chain = [P];
    if (initial.length) {
      chain.push(initial);
      while (chain.at(-1)!.length > 1) {
        const rem = integer.remainder(chain.at(-2)!, chain.at(-1)!);
        if (!rem.length) break;
        chain.push(rem.map((x) => -x));
      }
    }
    const varAt = (x: ReturnType<typeof read>) => {
      const signs = chain.map((p) => rightSign(p, x));
      let prev = 0,
        v = 0;
      for (const s of signs) {
        if (s) {
          if (prev && s !== prev) v++;
          prev = s;
        }
      }
      return { signs, variation: v };
    };
    const left = varAt(L),
      right = varAt(R);
    return {
      sum: left.variation - right.variation,
      left,
      right,
      chain: chain.map((p) => p.map(String)),
    };
  }
  const roots = query([1n]),
    q = query(Q);
  if (roots.sum < 0 || roots.sum > P.length - 1 || Math.abs(q.sum) > roots.sum)
    throw new Error('Sturm-Tarski sign count invariant failed');
  return {
    status: 'certified-exact-Sturm-Tarski-query' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      distinctRealRoots: roots.sum,
      signSum: q.sum,
      rootCountWitness: roots,
      queryWitness: q,
      intervalConvention: '(left,right]' as const,
      signAtSingleRoot:
        roots.sum === 1
          ? q.sum > 0
            ? ('positive' as const)
            : q.sum < 0
              ? ('negative' as const)
              : ('zero' as const)
          : null,
      rootApproximationNeeded: false as const,
    },
  };
}
