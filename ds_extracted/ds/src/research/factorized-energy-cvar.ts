/** Exact lower-tail energy CVaR of a declared independent product law. */
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { assertUnitStateProbabilityMass } from '../core/solver-common.js';

export interface FactorizedEnergyCvarRequest {
  readonly factors: ReadonlyArray<{
    readonly id: string;
    /** Exact energies in units of 2^-1074, canonical signed integer strings. */
    readonly energyUnits: readonly string[];
    readonly rawBornWeights: readonly number[];
  }>;
  readonly alpha: { readonly numerator: number | string; readonly denominator: number | string };
  /** Optional inclusive exact joint energy threshold. */
  readonly atMostEnergyUnits?: string;
  readonly independence: 'declared-product-of-factor-distributions';
  readonly maxBins: number;
  readonly maxWork: number;
  readonly maxRationalBits: number;
}
const integer = (v: number, lo: number, hi: number) =>
  Number.isSafeInteger(v) && v >= lo && v <= hi;
const abs = (v: bigint) => (v < 0n ? -v : v);
const gcd = (a: bigint, b: bigint): bigint => {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
function fraction(n: bigint, d: bigint) {
  if (d <= 0n) throw new Error('Invalid CVaR denominator');
  const g = gcd(n, d);
  return {
    numerator: (n / g).toString(),
    denominator: (d / g).toString(),
    exponent2: -1074 as const,
  };
}
interface Distribution {
  weights: Map<bigint, bigint>;
  denominator: bigint;
}
/** Sum-cost CVaR is not the sum of factor CVaRs. Convolve exact energy bins
 * with the exact rational normalization of provided binary64 Born weights.
 * This certifies the represented numerical distribution, not exact physical
 * amplitudes, and assumes the explicitly declared independent factors. */
export function evaluateFactorizedEnergyCvar(input: FactorizedEnergyCvarRequest) {
  const r = structuredClone(input),
    bits = r.maxRationalBits,
    assumption: unknown = r.independence;
  if (
    assumption !== 'declared-product-of-factor-distributions' ||
    !integer(r.factors.length, 1, 512) ||
    !integer(r.maxBins, 1, 65536) ||
    !integer(r.maxWork, 1, 5_000_000) ||
    !integer(bits, 1, 65536)
  )
    throw new RangeError('Invalid factorized CVaR product-law context');
  const alpha = parseExactProbabilityFraction(r.alpha.numerator, r.alpha.denominator, bits);
  if (alpha.p === 0n) throw new RangeError('Positive CVaR tail mass required');
  const threshold = (() => {
    const v = r.atMostEnergyUnits;
    if (v === undefined) return null;
    if (typeof v !== 'string' || v.length > 1250 || !/^(0|-?[1-9][0-9]*)$/.test(v))
      throw new RangeError('Invalid joint energy threshold');
    const k = BigInt(v);
    if (abs(k).toString(2).length > 4096)
      throw new RangeError('Joint threshold bit budget exceeded');
    return k;
  })();
  const seen = new Set<string>();
  let work = 0,
    peakBins = 1;
  const charge = () => {
    if (++work > r.maxWork) throw new RangeError('Factor CVaR convolution work budget exceeded');
  };
  const bounded = (x: bigint) => {
    if (abs(x).toString(2).length > bits)
      throw new RangeError('Factor CVaR rational bit budget exceeded');
  };
  const boundedFraction = (num: bigint, den: bigint) => {
    const r = fraction(num, den);
    bounded(BigInt(r.denominator));
    return r;
  };
  function reduce(d: Distribution): Distribution {
    let g = d.denominator,
      total = 0n;
    for (const v of d.weights.values()) {
      total += v;
      g = gcd(g, v);
    }
    if (total !== d.denominator) throw new Error('Factor CVaR probability mass not conserved');
    if (g > 1n) {
      for (const [k, v] of d.weights) d.weights.set(k, v / g);
    }
    const den = d.denominator / g;
    bounded(den);
    return { weights: d.weights, denominator: den };
  }
  function parse(f: (typeof r.factors)[number]): Distribution {
    if (
      typeof f.id !== 'string' ||
      !f.id.trim() ||
      seen.has(f.id) ||
      !integer(f.energyUnits.length, 1, 65536) ||
      f.energyUnits.length !== f.rawBornWeights.length
    )
      throw new RangeError('Invalid or duplicate factor CVaR spectrum');
    seen.add(f.id);
    const weights = new Map<bigint, bigint>();
    let den = 0n,
      mass = 0;
    for (let i = 0; i < f.energyUnits.length; i++) {
      charge();
      const e = f.energyUnits[i]!,
        p = f.rawBornWeights[i]!;
      if (
        typeof e !== 'string' ||
        e.length > 1250 ||
        !/^(0|-?[1-9][0-9]*)$/.test(e) ||
        !Number.isFinite(p) ||
        p < 0
      )
        throw new RangeError('Invalid exact factor energy or Born weight');
      mass += p;
      const k = BigInt(e);
      if (abs(k).toString(2).length > 4096)
        throw new RangeError('Factor energy bit budget exceeded');
      const v = exactBinary64Units(p);
      den += v;
      if (v === 0n) continue;
      if (!weights.has(k) && weights.size >= r.maxBins)
        throw new RangeError('Factor CVaR bin budget exceeded');
      weights.set(k, (weights.get(k) ?? 0n) + v);
    }
    assertUnitStateProbabilityMass(mass);
    if (den <= 0n) throw new Error('Factor CVaR has zero Born mass');
    peakBins = Math.max(peakBins, weights.size);
    return reduce({ weights, denominator: den });
  }
  function tail(d: Distribution, captureThreshold = false) {
    const target = alpha.p * d.denominator;
    let remaining = target,
      weighted = 0n,
      mean = 0n,
      thresholdMass = 0n,
      boundary: bigint | null = null;
    for (const [e, count] of [...d.weights].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      charge();
      mean += e * count;
      if (captureThreshold && threshold !== null && e <= threshold) thresholdMass += count;
      if (remaining === 0n) continue;
      const capacity = count * alpha.q,
        take = remaining < capacity ? remaining : capacity;
      weighted += take * e;
      remaining -= take;
      boundary = e;
    }
    if (remaining !== 0n || boundary === null) throw new Error('CVaR tail population incomplete');
    return { weighted, target, mean, boundary, thresholdMass };
  }
  const marginal = [];
  let joint: Distribution = { weights: new Map([[0n, 1n]]), denominator: 1n };
  for (const f of r.factors) {
    const local = parse(f),
      localTail = tail(local);
    marginal.push({
      id: f.id,
      bins: local.weights.size,
      meanEnergy: boundedFraction(localTail.mean, local.denominator),
      lowerTailCvar: boundedFraction(localTail.weighted, localTail.target),
    });
    const next = new Map<bigint, bigint>();
    for (const [a, x] of joint.weights)
      for (const [b, y] of local.weights) {
        charge();
        const e = a + b;
        if (!next.has(e) && next.size >= r.maxBins)
          throw new RangeError('Factor CVaR bin budget exceeded');
        next.set(e, (next.get(e) ?? 0n) + x * y);
      }
    joint = reduce({ weights: next, denominator: joint.denominator * local.denominator });
    peakBins = Math.max(peakBins, joint.weights.size);
  }
  const t = tail(joint, true);
  const targetProbability =
    threshold === null
      ? null
      : (() => {
          const g = gcd(t.thresholdMass, joint.denominator);
          return {
            numerator: (t.thresholdMass / g).toString(),
            denominator: (joint.denominator / g).toString(),
          };
        })();
  // Use reduced signed fractions for the (generally wrong) sum-of-local
  // lower-tail comparator rather than rounding it into the joint CVaR.
  let localNumerator = 0n,
    localDenominator = 1n;
  for (const a of marginal) {
    const n = BigInt(a.lowerTailCvar.numerator),
      d = BigInt(a.lowerTailCvar.denominator);
    const g = gcd(localDenominator, d);
    localNumerator = localNumerator * (d / g) + n * (localDenominator / g);
    localDenominator = (localDenominator / g) * d;
    const reduced = gcd(localNumerator, localDenominator);
    localNumerator /= reduced;
    localDenominator /= reduced;
    bounded(localDenominator);
  }
  return {
    work,
    peakBins,
    jointBins: joint.weights.size,
    meanEnergy: boundedFraction(t.mean, joint.denominator),
    lowerTailCvar: boundedFraction(t.weighted, t.target),
    cutoffEnergyUnits: t.boundary.toString(),
    ...(targetProbability === null
      ? {}
      : { atMostEnergyUnits: r.atMostEnergyUnits!, atMostEnergyProbability: targetProbability }),
    sumOfLocalCvarsCounterfactual: boundedFraction(localNumerator, localDenominator),
    globalMinusLocalCvar: boundedFraction(
      t.weighted * localDenominator - localNumerator * t.target,
      t.target * localDenominator,
    ),
    factorMarginals: marginal,
    exactNormalizedBinary64ProductLaw: true as const,
    physicalStateOrQuantumAdvantageCertified: false as const,
  };
}
