import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface HeraldRateConfidenceRequest {
  readonly contextId: string;
  readonly evidenceOrigin: 'synthetic' | 'simulated' | 'measured';
  readonly samplingModel: 'fixed-n-iid-bernoulli-per-declared-profile';
  readonly profiles: ReadonlyArray<{
    readonly checkId: string;
    readonly populationId: string;
    readonly trials: number;
    readonly successes: number;
    readonly alpha: Fraction;
  }>;
  readonly maximumFamilyAlpha: Fraction;
  readonly gridBits: number;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}
/** Simultaneous exact outward dyadic Bernoulli rate lower bounds. Bonferroni
 * combines the fixed-n conditional per-profile statements without requiring
 * independent estimates; the declared IID model is not authenticated. */
export function certifyHeraldRateConfidence(input: HeraldRateConfidenceRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const label = (v: unknown): v is string =>
    typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
  const model: unknown = r.samplingModel;
  if (
    !label(r.contextId) ||
    !['synthetic', 'simulated', 'measured'].includes(r.evidenceOrigin) ||
    model !== 'fixed-n-iid-bernoulli-per-declared-profile' ||
    !safe(r.profiles.length, 1, 64) ||
    !safe(r.gridBits, 8, 64) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxWork, 1, 5000000)
  )
    throw new RangeError('Invalid bounded herald rate confidence model');
  const bits = r.maxIntegerBits,
    parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const family = parse(r.maximumFamilyAlpha);
  if (family.p <= 0n || family.p >= family.q)
    throw new RangeError('Invalid herald rate family alpha');
  const ids = new Set<string>(),
    populations = new Set<string>();
  let allocated = exactProbability(0n, 1n, bits);
  for (const p of r.profiles) {
    if (
      !label(p.checkId) ||
      !label(p.populationId) ||
      ids.has(p.checkId) ||
      populations.has(p.populationId) ||
      !safe(p.trials, 1, 2048) ||
      !safe(p.successes, 0, p.trials)
    )
      throw new RangeError('Invalid or duplicate herald rate profile population');
    ids.add(p.checkId);
    populations.add(p.populationId);
    const alpha = parse(p.alpha);
    if (alpha.p <= 0n || alpha.p >= alpha.q) throw new RangeError('Invalid herald profile alpha');
    const n = allocated.p * alpha.q + alpha.p * allocated.q,
      d = allocated.q * alpha.q;
    if (n * family.q > family.p * d)
      throw new RangeError('Herald confidence allocations exceed family alpha');
    allocated = addExactProbability(allocated, alpha, bits);
  }
  const scope =
    'simultaneous-fixed-n-declared-iid-herald-rate-lower-bounds-not-device-model-validation' as const;
  let work = 0;
  const rows = [];
  for (const p of r.profiles) {
    if (work === r.maxWork)
      return { status: 'confidence-budget-exhausted' as const, scope, certificate: null };
    const bracket = invertExactBinomialLowerBracket(
      p.trials,
      p.successes,
      parse(p.alpha),
      r.gridBits,
      bits,
      r.maxWork - work,
    );
    if (bracket === null)
      return { status: 'confidence-budget-exhausted' as const, scope, certificate: null };
    work += bracket.requiredWork;
    rows.push({
      checkId: p.checkId,
      populationId: p.populationId,
      trials: p.trials,
      successes: p.successes,
      lowerRate: serializeExactProbability(
        exactProbability(bracket.lower, bracket.denominator, bits),
      ),
      adjacentRate: serializeExactProbability(
        exactProbability(bracket.adjacentUpper, bracket.denominator, bits),
      ),
      dyadicBracket: {
        lower: bracket.lower.toString(),
        upper: bracket.adjacentUpper.toString(),
        denominator: bracket.denominator.toString(),
      },
    });
  }
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      contextId: r.contextId,
      profileDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      evidenceOrigin: r.evidenceOrigin,
      simultaneousConfidenceLower: serializeExactProbability(
        exactProbability(allocated.q - allocated.p, allocated.q, bits),
      ),
      rows,
      work,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
