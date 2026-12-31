import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { czzdPrimitiveIntegerPolynomial } from './czzd-primitive-integer-polynomial.js';
import type {
  certifyCzzdPositiveSignRemainder,
  CzzdPositiveSignRemainderRequest,
} from './czzd-positive-sign-remainder.js';
export type CzzdPositiveSignRemainderReport = ReturnType<typeof certifyCzzdPositiveSignRemainder>;
/** Independently verify every positive-scale integer relation and its
 * exact cancellation at a base root, including the signed initial content
 * normalization. No trust in the producer's reduction counter or sign. */
export function verifyCzzdPositiveSignRemainder(
  input: CzzdPositiveSignRemainderRequest,
  claimed: CzzdPositiveSignRemainderReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-positive-scale-remainder-relations-and-sign-preservation-replay' as const;
  if (
    r.balancedCubic.length !== 4 ||
    r.queryPolynomial.length < 1 ||
    r.queryPolynomial.length > 73 ||
    !Number.isSafeInteger(r.maxSteps) ||
    r.maxSteps < 1 ||
    r.maxSteps > 100
  )
    throw new RangeError('Invalid sign remainder replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    a = boundedComplexRational(r.maxRationalBits),
    integer = czzdPrimitiveIntegerPolynomial(r.maxRationalBits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex'),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const B = integer.fromRational(r.balancedCubic.map(read), true),
    Q = integer.fromRational(r.queryPolynomial.map(read), false);
  if (B.length !== 4) throw new RangeError('Nonzero base cubic required');
  if (
    c.modelDigest !== digest(r) ||
    JSON.stringify(c.basePrimitive) !== JSON.stringify(B.map(String)) ||
    JSON.stringify(c.originalQueryPrimitive) !== JSON.stringify(Q.map(String)) ||
    c.steps.length > r.maxSteps ||
    c.intermediateBitBudget !== integer.maxIntermediateBits ||
    JSON.stringify([
      c.signPreservedAtEveryBalancedRoot,
      c.numericEqualityToOriginalQueryAsserted,
    ]) !== JSON.stringify([true, false])
  )
    return mismatch('initial signed primitive input or scope mismatch');
  const parse = (s: string) => integer.parsePrimitive([{ numerator: s, denominator: '1' }])[0]!;
  let current = [...Q];
  for (const step of c.steps) {
    if (
      current.length < 4 ||
      step.shift !== current.length - 4 ||
      step.beforeDigest !== digest(current.map(String))
    )
      return mismatch('invalid step degree or initial identity');
    const scale = parse(step.positiveScale),
      factor = parse(step.subtractFactor),
      content = parse(step.positiveContent);
    if (scale <= 0n || content <= 0n || scale !== B[3] || factor !== current.at(-1))
      return mismatch('nonpositive scale or invalid cancellation factor');
    const result = Array.from({ length: current.length }, (_, i) =>
      integer.check(scale * current[i]! - factor * (B[i - step.shift] ?? 0n)),
    );
    if (result.some((x) => x % content !== 0n))
      return mismatch('nonintegral positive-content division');
    const divided = result.map((x) => x / content);
    while (divided.at(-1) === 0n) divided.pop();
    const prim = integer.primitive(divided);
    if (
      JSON.stringify(prim.map(String)) !== JSON.stringify(divided.map(String)) ||
      divided.length >= current.length ||
      step.afterDigest !== digest(divided.map(String))
    )
      return mismatch('incorrect content normalization or degree reduction');
    current = divided;
  }
  if (
    current.length > 3 ||
    JSON.stringify(c.signRemainder) !== JSON.stringify(current.length ? current.map(String) : ['0'])
  )
    return mismatch('incomplete or altered final sign remainder');
  return {
    status: 'verified-positive-scale-sign-remainder' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      steps: c.steps.length,
      signPreservedAtEveryBalancedRoot: true as const,
    },
  };
}
