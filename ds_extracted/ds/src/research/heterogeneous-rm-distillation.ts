/** arXiv:2612.45627v1: independent heterogeneous phase errors and the
 * Reed–Muller acceptance-only bound. Ideal postselection, no circuit faults. */
import { evaluateCorrelatedDistillation } from './correlated-distillation.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';

type Fraction = { readonly numerator: string; readonly denominator: string };
const parse = (p: Fraction) => parseExactProbabilityFraction(p.numerator, p.denominator, 4096);
const rmRows = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 15 }, (_, j) => String(((j + 1) >> i) & 1)).join(''),
).concat(['1'.repeat(15)]);

/** Exact 15-to-1 independent, independently twirled input Z probabilities.
 * Reuses the existing certified triorthogonal categorical convolution rather
 * than fitting a common p from acceptance. */
export function evaluateHeterogeneousRm15(input: readonly Fraction[]) {
  if (input.length !== 15) throw new RangeError('RM15 expects exactly fifteen input rates');
  const probabilities = input.map(parse);
  if (probabilities.some((p) => 2n * p.p > p.q))
    throw new RangeError('RM15 acceptance domain requires input rates <= 1/2');
  const reference = evaluateCorrelatedDistillation({
    code: {
      qubits: 15,
      rows: rmRows,
      maxWeight: 3,
      maxDistanceCombinations: 100000,
      pairingTrials: 0,
      pairingSeed: 1,
      maxPairingWork: 1000,
    },
    groups: probabilities.map((p, i) => ({
      id: 'input-' + i,
      positions: [i],
      outcomes: [
        { mask: '0', weight: (p.q - p.p).toString() },
        { mask: '1', weight: p.p.toString() },
      ],
    })),
    maxStates: 32,
    maxTransitions: 100000,
  });
  const best = probabilities.reduce((a, b) => (a.p * b.q <= b.p * a.q ? a : b));
  const error = {
    p: BigInt(reference.conditionalAnyLogicalError.numerator),
    q: BigInt(reference.conditionalAnyLogicalError.denominator),
  };
  return {
    ...reference,
    inputMinimum: serializeExactProbability(best),
    improvesCleanestInput: error.p * best.q < best.p * error.q,
    matchesOrImprovesCleanestInput: error.p * best.q <= best.p * error.q,
  };
}

/** Sharp analytic Eq. (7), evaluated as a conservative exact rational
 * enclosure. A lower confidence endpoint may be supplied separately, but
 * this function does not confer confidence on a raw empirical pass fraction. */
export function rmAcceptanceOnlyErrorUpperBound(acceptanceLower: Fraction, precisionBits = 64) {
  const a = parseExactProbabilityFraction(
    acceptanceLower.numerator,
    acceptanceLower.denominator,
    32768,
  );
  if (!Number.isSafeInteger(precisionBits) || precisionBits < 8 || precisionBits > 256)
    throw new RangeError('Invalid dyadic square-root precision');
  if (4n * a.p <= a.q)
    return {
      upper: serializeExactProbability({ p: 1n, q: 2n }),
      precisionBits,
      scope: 'declared-independent-RM-phase-errors-acceptance-lower-bound' as const,
    };
  const scale = 1n << BigInt(precisionBits);
  const n = 4n * a.p - a.q,
    d = 3n * a.q;
  // Floor sqrt(n/d) * scale by exact comparison, not a rounded float.
  let lo = 0n,
    hi = scale + 1n;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if (mid * mid * d <= n * scale * scale) lo = mid;
    else hi = mid;
  }
  const t = scale - lo;
  const num = t * t * t * a.q,
    den = 8n * scale * scale * scale * a.p;
  const bound = 2n * num >= den ? { p: 1n, q: 2n } : exactProbability(num, den, 65536);
  return {
    upper: serializeExactProbability(bound),
    precisionBits,
    scope: 'declared-independent-RM-phase-errors-acceptance-lower-bound' as const,
  };
}
