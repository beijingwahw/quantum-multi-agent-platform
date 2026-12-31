import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import {
  replayCrossBlockErasureCnot,
  replayPostCnotDoubleLoss,
} from './cross-block-erasure-cnot-replay.js';
import type { ProbabilityFractionInput } from './independent-hit-probability-budget.js';

export interface TransversalErasureEventBudget {
  readonly contextId: string;
  /** After each ideal physical CNOT, at most one participant may be lost.
   * Different physical pair events are declared independent. */
  readonly pairs: ReadonlyArray<{
    readonly site: number;
    readonly controlLoss: ProbabilityFractionInput;
    readonly targetLoss: ProbabilityFractionInput;
  }>;
  readonly maxRationalBits: number;
}
const arr = (v: unknown): boolean => Array.isArray(v);
/** Conditional logical failure upper bound from exact postgate erasure events.
 * Certified safe histories have at most one flag in either block. Uncertified
 * histories are not assumed to fail, but their full probability is charged.
 * This intentionally excludes errors in gates, flag detection and recovery. */
export function certifyTransversalErasureEventBudget(r: TransversalErasureEventBudget) {
  const bits = r.maxRationalBits;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !arr(r.pairs) ||
    r.pairs.length !== 4
  )
    throw new RangeError('Expected complete four-pair erasure event bank');
  const seen = new Set<number>();
  const pairs = r.pairs
    .map((p) => {
      const raw: unknown = p;
      if (
        raw === null ||
        typeof raw !== 'object' ||
        !Number.isSafeInteger(p.site) ||
        p.site < 0 ||
        p.site >= 4 ||
        seen.has(p.site)
      )
        throw new RangeError('Invalid or duplicate transversal pair');
      seen.add(p.site);
      const a = parseExactProbabilityFraction(
          p.controlLoss.numerator,
          p.controlLoss.denominator,
          bits,
        ),
        b = parseExactProbabilityFraction(p.targetLoss.numerator, p.targetLoss.denominator, bits),
        total = addExactProbability(a, b, bits),
        none = exactProbability(total.q - total.p, total.q, bits);
      return { site: p.site, weights: [none, a, b] };
    })
    .sort((a, b) => a.site - b.site);
  const zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const multiply = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  let proven = zero,
    unverified = zero,
    atLeastTwo = zero;
  let provenHistories = 0,
    unverifiedHistories = 0;
  const historyProof = new Set<string>();
  function visit(index: number, a: number[], b: number[], mass: ExactProbability) {
    if (index === pairs.length) {
      if (a.length + b.length >= 2) atLeastTwo = addExactProbability(atLeastTwo, mass, bits);
      if (a.length <= 1 && b.length <= 1) {
        if (a.length + b.length === 1) {
          const replay = replayCrossBlockErasureCnot({
            erasedBlock: a.length === 1 ? 'control' : 'target',
            site: (a[0] ?? b[0])!,
            timing: 'after',
          });
          if (!replay.allCorrectedKrausScalarLogicalCnot)
            throw new Error('Single-loss replay failed');
        } else if (a.length === 1 && b.length === 1) {
          if (!replayPostCnotDoubleLoss(a[0]!, b[0]!).allCorrectedKrausScalarLogicalCnot)
            throw new Error('Double-loss replay failed');
        }
        historyProof.add(JSON.stringify([a, b]));
        proven = addExactProbability(proven, mass, bits);
        provenHistories++;
      } else {
        unverified = addExactProbability(unverified, mass, bits);
        unverifiedHistories++;
      }
      return;
    }
    const pair = pairs[index]!;
    for (const [outcome, w] of pair.weights.entries()) {
      if (outcome === 1) a.push(pair.site);
      if (outcome === 2) b.push(pair.site);
      visit(index + 1, a, b, multiply(mass, w));
      if (outcome === 1) a.pop();
      if (outcome === 2) b.pop();
    }
  }
  visit(0, [], [], one);
  const total = addExactProbability(proven, unverified, bits);
  if (total.p !== total.q) throw new Error('Postgate erasure mass not conserved');
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify([
          r.contextId,
          pairs.map((p) => [p.site, p.weights.map(serializeExactProbability)]),
          [...historyProof].sort(),
        ]),
      )
      .digest('hex'),
    provenHistories,
    unverifiedHistories,
    enumeratedHistories: provenHistories + unverifiedHistories,
    provenRecoveryMass: serializeExactProbability(proven),
    conditionalLogicalFailureUpperBound: serializeExactProbability(unverified),
    countOnlyAtLeastTwoFaultBound: serializeExactProbability(atLeastTwo),
    scope: 'independent-exclusive-postgate-loss-with-ideal-refill-and-syndrome' as const,
    deviceThresholdClaimed: false as const,
  };
}
