import {
  certifySubspaceSmallAngleObjectiveMass,
  type SubspaceSmallAngleObjectiveMassRequest,
} from './subspace-small-angle-objective-mass.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
export interface SubspaceAnalyticShotBudgetRequest extends SubspaceSmallAngleObjectiveMassRequest {
  readonly desiredAtLeastOneSuccess: { readonly numerator: string; readonly denominator: string };
  readonly maximumDeclaredShots: string;
}
/** Independent ideal repeats with per-shot probability p>=L satisfy
 * P(at least one) >= N L/(1+N L), since (1-L)^(-N)>=1+N L.
 * This gives an exact sufficient integer shot budget, not minimum or
 * physically attainable throughput. */
export function certifySubspaceAnalyticShotBudget(input: SubspaceAnalyticShotBudgetRequest) {
  const r = structuredClone(input);
  if (
    typeof r.maximumDeclaredShots !== 'string' ||
    r.maximumDeclaredShots.length > 4096 ||
    !/^(0|[1-9][0-9]*)$/.test(r.maximumDeclaredShots)
  )
    throw new RangeError('Invalid declared analytic shot cap');
  const target = parseExactProbabilityFraction(
      r.desiredAtLeastOneSuccess.numerator,
      r.desiredAtLeastOneSuccess.denominator,
      256,
    ),
    cap = BigInt(r.maximumDeclaredShots);
  const scope =
    'exact-sufficient-independent-ideal-shot-budget-from-analytic-objective-event-lower-bound-not-minimum-or-hardware-throughput' as const;
  const mass = certifySubspaceSmallAngleObjectiveMass(r);
  if (mass.certificate === null)
    return { status: 'analytic-objective-proof-withheld' as const, scope, certificate: null };
  const bits = r.maxProbabilityCertificateBits,
    p = parseExactProbabilityFraction(
      mass.certificate.objectiveEventProbabilityLower.numerator,
      mass.certificate.objectiveEventProbabilityLower.denominator,
      bits,
    );
  let needed: bigint | null;
  if (target.p === 0n) needed = 0n;
  else if (p.p === 0n) needed = null;
  else if (p.p === p.q) needed = 1n;
  else if (target.p === target.q) needed = null;
  else {
    const n = target.p * p.q,
      d = (target.q - target.p) * p.p;
    needed = (n + d - 1n) / d;
  }
  try {
    const bound =
      cap === 0n
        ? exactProbability(0n, 1n, bits)
        : p.p === p.q
          ? exactProbability(1n, 1n, bits)
          : exactProbability(cap * p.p, p.q + cap * p.p, bits);
    if (needed !== null && needed <= cap && bound.p * target.q < target.p * bound.q)
      throw new Error('Analytic sufficient shot budget inequality mismatch');
    return {
      status:
        needed !== null && needed <= cap
          ? ('sufficient-declared-shot-cap' as const)
          : ('shot-cap-not-certified-sufficient' as const),
      scope,
      certificate: {
        objectiveProof: mass.certificate,
        desiredAtLeastOneSuccess: r.desiredAtLeastOneSuccess,
        sufficientShots: needed?.toString() ?? null,
        maximumDeclaredShots: r.maximumDeclaredShots,
        guaranteedAtCap: serializeExactProbability(bound),
        minimumShotClaimAllowed: false as const,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'shot-rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
