import {
  certifyEarlySwitchSyndromeDeadline,
  type EarlySwitchSyndromeDeadlineRequest,
} from './exact-early-switch-syndrome-deadline.js';
import { optimizeExactSyndromeCutoffs } from './exact-syndrome-cutoff-allocation.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
/** Finite static-versus-early-completion-switch comparison on identical
 * declared independent acquisition distributions, caps, and round deadline. */
export function compareExactSyndromeSwitchPolicies(input: EarlySwitchSyndromeDeadlineRequest) {
  const r = structuredClone(input),
    early = certifyEarlySwitchSyndromeDeadline(r);
  const scope =
    'exact-declared-independent-static-versus-early-switch-acquisition-not-empirical-qec' as const;
  if (early.certificate === null)
    return { status: 'early-switch-proof-withheld' as const, scope, certificate: null };
  const fixed = optimizeExactSyndromeCutoffs({
    ...r,
    crossCheckAssumption: 'independent-across-checks',
  });
  if (fixed.certificate === null)
    return { status: 'static-proof-withheld' as const, scope, certificate: null };
  const parse = (x: { numerator: string; denominator: string }) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, r.maxRationalBits);
  const a = parse(early.certificate.completeAllByDeadline),
    b = parse(fixed.certificate.allAcquiredLowerBound);
  if (a.p * b.q < b.p * a.q)
    throw new Error('Early switch event excludes a completed static acquisition path');
  let advantage: ReturnType<typeof exactProbability>;
  try {
    advantage = exactProbability(a.p * b.q - b.p * a.q, a.q * b.q, r.maxRationalBits);
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'comparison-rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
  return {
    status: 'certified-comparison' as const,
    scope,
    certificate: {
      staticPlan: fixed.certificate,
      earlySwitch: early.certificate,
      absoluteCompleteAcquisitionGain: serializeExactProbability(advantage),
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
