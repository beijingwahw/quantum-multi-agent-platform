import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  compileAbstractCssScenarioTableBundle,
  type AbstractCssScenarioTableBundleRequest,
} from './abstract-css-scenario-table-bundle.js';
export interface AbstractCssRobustScenarioDecoderRequest extends AbstractCssScenarioTableBundleRequest {
  readonly maximumPolicyWork: number;
}
type Rational = ReturnType<typeof serializeSignedRational>;
type Choice = { detector: string; coset: string };
type Scored = {
  policy: Choice[];
  truncatedByScenario: Rational[];
  worstTruncated: Rational;
  worstOptimistic: Rational;
};
/** Exact nonadaptive deterministic recovery policy shared across declared
 * independent-location noise scenarios. Unlike a scenario-aware oracle,
 * this policy sees the detector record but never the scenario identity. */
export function optimizeAbstractCssRobustScenarioDecoder(
  input: AbstractCssRobustScenarioDecoderRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-repeated-CSS-fixed-detector-policy-robust-scenario-envelope' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max,
    S = r.scenarios.length;
  if (!safe(r.maximumPolicyWork, 1, 100000000))
    throw new RangeError('Invalid robust decoder scenario or work limits');
  const tableRequest: AbstractCssScenarioTableBundleRequest = {
    common: r.common,
    scenarios: r.scenarios,
    maximumIndependentDecoderWorkPerScenario: r.maximumIndependentDecoderWorkPerScenario,
    maximumAggregateDeclaredDecoderWork: r.maximumAggregateDeclaredDecoderWork,
    maximumDetectorRecords: r.maximumDetectorRecords,
  };
  let bundle: ReturnType<typeof compileAbstractCssScenarioTableBundle>;
  try {
    bundle = compileAbstractCssScenarioTableBundle(tableRequest);
  } catch (error) {
    if (
      error instanceof RangeError &&
      error.message === 'Invalid declared scenario table population or work limits'
    )
      throw new RangeError('Invalid robust decoder scenario or work limits', { cause: error });
    throw error;
  }
  if (!bundle.certificate)
    return bundle.status === 'scenario-table-observed-detector-population-withheld'
      ? { status: 'robust-decoder-policy-work-withheld' as const, scope, certificate: null }
      : { status: 'robust-decoder-scenario-proof-withheld' as const, scope, certificate: null };
  const { proofs, records } = bundle.certificate;
  const a = boundedComplexRational(r.common.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Rational) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    gt = (x: SignedRational, y: SignedRational) => a.sub(x, y).n > 0n,
    min = (x: SignedRational[]) => x.reduce((m, v) => (gt(m, v) ? v : m), one);
  const dictionaries: Array<Map<string, Map<string, SignedRational>>> = [],
    tails: SignedRational[] = [],
    aware: SignedRational[] = [];
  for (const proof of proofs) {
    const d = proof.decoder.certificate!;
    dictionaries.push(
      new Map(
        d.rows.map((row) => [row.detector, new Map(row.cosets.map((x) => [x.coset, f(x.mass)]))]),
      ),
    );
    tails.push(f(d.unexaminedTailMass));
    aware.push(a.sub(one, f(d.optimalLogicalFailureUpper)));
  }
  const policyCount = records.reduce((p, row) => p * BigInt(row.cosets.length), 1n),
    work = policyCount * BigInt(records.length * S + S * 4 + 10);
  if (records.length > r.maximumDetectorRecords || work > BigInt(r.maximumPolicyWork))
    return { status: 'robust-decoder-policy-work-withheld' as const, scope, certificate: null };
  let best: Scored | null = null,
    bestLower: SignedRational | null = null,
    bestOptimistic = zero,
    examined = 0;
  const visit = (i: number, policy: Choice[], sums: SignedRational[]) => {
    if (i < records.length) {
      const row = records[i]!;
      for (const coset of row.cosets)
        visit(
          i + 1,
          [...policy, { detector: row.detector, coset }],
          sums.map((v, j) => a.add(v, dictionaries[j]!.get(row.detector)?.get(coset) ?? zero)),
        );
      return;
    }
    examined++;
    const lower = min(sums),
      upper = min(sums.map((v, j) => a.add(v, tails[j]!)));
    if (gt(upper, bestOptimistic)) bestOptimistic = upper;
    if (!bestLower || gt(lower, bestLower)) {
      bestLower = lower;
      best = {
        policy,
        truncatedByScenario: sums.map(serializeSignedRational),
        worstTruncated: serializeSignedRational(lower),
        worstOptimistic: serializeSignedRational(upper),
      };
    }
  };
  visit(
    0,
    [],
    Array.from({ length: S }, () => zero),
  );
  const chosen = best as Scored | null;
  if (!chosen || BigInt(examined) !== policyCount)
    throw new Error('Incomplete original robust recovery policy population');
  const known = f(chosen.worstTruncated),
    certificate = {
      proofs,
      records,
      policyCount: String(policyCount),
      requiredPolicyWork: String(work),
      policyPopulationExamined: examined,
      selected: chosen,
      optimalDeterministicWorstCaseFailureLower: serializeSignedRational(
        a.sub(one, bestOptimistic),
      ),
      optimalDeterministicWorstCaseFailureUpper: serializeSignedRational(a.sub(one, known)),
      scenarioAwareTruncatedWorstCaseSuccess: serializeSignedRational(min(aware)),
      unexaminedTailByScenario: tails.map(serializeSignedRational),
      scenarioIdentityUnavailableToPolicy: true as const,
      randomizedPolicyOptimumEstablished: false as const,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'certified-declared-fixed-detector-policy-robust-scenario-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
