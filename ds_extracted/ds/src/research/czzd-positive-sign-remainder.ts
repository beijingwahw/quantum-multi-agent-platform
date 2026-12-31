import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { czzdPrimitiveIntegerPolynomial } from './czzd-primitive-integer-polynomial.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdPositiveSignRemainderRequest {
  readonly balancedCubic: readonly Fraction[];
  readonly queryPolynomial: readonly Fraction[];
  readonly maxSteps: number;
  readonly maxRationalBits: number;
}
/** Fraction-free sign-preserving query reduction. Each pseudo-remainder
 * step is R'=(positiveScale*R-factor*t^shift*B)/positiveContent.
 * Thus its sign at every exact base root is unchanged, even though its
 * numeric value is scaled. No aggregate rational quotient is required. */
export function certifyCzzdPositiveSignRemainder(input: CzzdPositiveSignRemainderRequest) {
  const r = structuredClone(input),
    scope =
      'exact-fraction-free-positive-scale-remainder-sign-identity-at-balanced-cubic-roots' as const;
  if (
    r.balancedCubic.length !== 4 ||
    r.queryPolynomial.length < 1 ||
    r.queryPolynomial.length > 73 ||
    !Number.isSafeInteger(r.maxSteps) ||
    r.maxSteps < 1 ||
    r.maxSteps > 100
  )
    throw new RangeError('Invalid positive sign reduction request');
  const a = boundedComplexRational(r.maxRationalBits),
    integer = czzdPrimitiveIntegerPolynomial(r.maxRationalBits),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    abs = (x: bigint) => (x < 0n ? -x : x),
    gcd = (x: bigint, y: bigint) => {
      x = abs(x);
      y = abs(y);
      while (y !== 0n) [x, y] = [y, x % y];
      return x;
    },
    digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
  try {
    const B = integer.fromRational(r.balancedCubic.map(read), true),
      Q = integer.fromRational(r.queryPolynomial.map(read), false);
    if (B.length !== 4) throw new RangeError('Nonzero affine cubic leading coefficient required');
    let remainder = [...Q];
    const steps: Array<{
      shift: number;
      positiveScale: string;
      subtractFactor: string;
      positiveContent: string;
      beforeDigest: string;
      afterDigest: string;
    }> = [];
    while (remainder.length >= B.length) {
      if (steps.length === r.maxSteps)
        return {
          status: 'positive-sign-reduction-step-budget-exhausted' as const,
          scope,
          certificate: null,
        };
      const shift = remainder.length - B.length,
        scale = B.at(-1)!,
        factor = remainder.at(-1)!,
        work = remainder.map((x) => integer.check(scale * x));
      for (let j = 0; j < B.length; j++)
        work[shift + j] = integer.check(work[shift + j]! - factor * B[j]!);
      while (work.at(-1) === 0n) work.pop();
      const content = work.length ? work.reduce((z, x) => gcd(z, x), 0n) : 1n,
        next = work.map((x) => integer.check(x / content));
      steps.push({
        shift,
        positiveScale: scale.toString(),
        subtractFactor: factor.toString(),
        positiveContent: content.toString(),
        beforeDigest: digest(remainder.map(String)),
        afterDigest: digest(next.map(String)),
      });
      remainder = next;
    }
    return {
      status: 'certified-positive-scale-sign-remainder' as const,
      scope,
      certificate: {
        modelDigest: digest(r),
        basePrimitive: B.map(String),
        originalQueryPrimitive: Q.map(String),
        signRemainder: remainder.length ? remainder.map(String) : ['0'],
        steps,
        intermediateBitBudget: integer.maxIntermediateBits,
        signPreservedAtEveryBalancedRoot: true as const,
        numericEqualityToOriginalQueryAsserted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'positive-sign-reduction-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
