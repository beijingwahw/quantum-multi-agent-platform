import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface SingleShotConditionalExactEnvelopeRequest {
  readonly qubits: number;
  readonly conservativeScale: number;
  readonly cycles: number;
  readonly maximumCycles: number;
  readonly physicalNoise: Fraction;
  readonly assertedThreshold: Fraction;
  readonly assertedC: Fraction;
  readonly assertedc: Fraction;
  readonly targetFailure: Fraction;
  readonly maxIntegerBits: number;
  readonly maxPowerWork: number;
  /** This premise is external: no finite audit can establish it. */
  readonly externallyJustifiedTheoremAssumptions: boolean;
}
/** Conditional evaluation of arXiv:2612.22323 Eq. (5) with externally
 * supplied constants. Floor the positive real exponent conservatively
 * for a noise ratio below one; evaluate exact integer-rational powers. */
export function evaluateSingleShotConditionalExactEnvelope(
  input: SingleShotConditionalExactEnvelopeRequest,
) {
  const r = structuredClone(input),
    scope =
      'conditional-exact-conservative-single-shot-theorem-envelope-external-assumptions-required' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    bits = r.maxIntegerBits;
  const premise: unknown = r.externallyJustifiedTheoremAssumptions;
  if (
    !safe(r.qubits, 1, 1_000_000_000) ||
    !safe(r.conservativeScale, 0, 1_000_000) ||
    !safe(r.cycles, 0, 1_000_000_000) ||
    !safe(r.maximumCycles, 0, 1_000_000_000) ||
    r.cycles > r.maximumCycles ||
    !safe(bits, 1, 65536) ||
    !safe(r.maxPowerWork, 1, 1_000_000) ||
    typeof premise !== 'boolean'
  )
    throw new RangeError('Invalid conditional single-shot envelope bounds');
  if (!premise)
    return {
      status: 'external-theorem-assumptions-not-asserted' as const,
      scope,
      certificate: null,
    };
  const parse = (f: Fraction) => parseExactProbabilityFraction(f.numerator, f.denominator, bits);
  const p = parse(r.physicalNoise),
    threshold = parse(r.assertedThreshold),
    target = parse(r.targetFailure);
  const positive = (f: Fraction) => {
    const val = (s: string) => {
      if (typeof s !== 'string' || s.length > Math.ceil(bits / 3) + 1 || !/^[1-9][0-9]*$/.test(s))
        throw new RangeError('Invalid asserted positive rational constant');
      const x = BigInt(s);
      if (x.toString(2).length > bits)
        throw new RangeError('Asserted constant integer budget exceeded');
      return x;
    };
    return { p: val(f.numerator), q: val(f.denominator) };
  };
  const C = positive(r.assertedC),
    c = positive(r.assertedc);
  if (threshold.p === 0n || p.p * threshold.q >= threshold.p * p.q)
    return { status: 'not-strictly-below-asserted-threshold' as const, scope, certificate: null };
  const exponent = (c.p * BigInt(r.conservativeScale)) / c.q;
  const ratio = exactProbability(p.p * threshold.q, p.q * threshold.p, bits);
  let work = 0;
  class Exhausted extends Error {}
  const check = (x: bigint) => {
    if (x.toString(2).length > bits) throw new Exhausted();
    return x;
  };
  const mul = (a: bigint, b: bigint) => {
    if (work === r.maxPowerWork) throw new Exhausted();
    work++;
    return check(a * b);
  };
  function power(base: bigint, e: bigint) {
    let v = 1n;
    while (e > 0n) {
      if (e % 2n !== 0n) v = mul(v, base);
      e /= 2n;
      if (e > 0n) base = mul(base, base);
    }
    return v;
  }
  try {
    const num = mul(mul(C.p, BigInt(r.qubits)), power(ratio.p, exponent)),
      den = mul(C.q, power(ratio.q, exponent));
    const perCycle = exactProbability(num > den ? den : num, den, bits),
      scaled = mul(num, BigInt(r.cycles)),
      bound = exactProbability(scaled > den ? den : scaled, den, bits);
    // For target=1, the min-with-one theorem bound is always admitted.
    const allowed =
      target.p === target.q || num === 0n
        ? BigInt(r.maximumCycles)
        : mul(target.p, den) / mul(target.q, num);
    const maxCycles = allowed > BigInt(r.maximumCycles) ? BigInt(r.maximumCycles) : allowed;
    return {
      status: 'conditional-envelope-evaluated' as const,
      scope,
      certificate: {
        integerExponent: exponent.toString(),
        ratio: serializeExactProbability(ratio),
        cappedPerCycleFailureUpper: serializeExactProbability(perCycle),
        failureUpperAtRequestedCycles: serializeExactProbability(bound),
        requestedCycles: r.cycles,
        maximumAdmittedCyclesWithinCap: Number(maxCycles),
        requestedCyclesAdmitted: bound.p * target.q <= target.p * bound.q,
        powerWork: work,
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return {
        status: 'exact-envelope-arithmetic-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
