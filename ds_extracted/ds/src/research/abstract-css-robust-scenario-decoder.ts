import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from './abstract-css-repeated-fault-decoder-envelope.js';
import {
  verifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeReport,
} from './abstract-css-repeated-fault-decoder-envelope-replay.js';
type Noise = Pick<
  AbstractCssRepeatedFaultDecoderEnvelopeRequest,
  'faultProbabilityByKind' | 'perLocationOverrides'
>;
export interface AbstractCssRobustScenarioDecoderRequest {
  readonly common: Omit<
    AbstractCssRepeatedFaultDecoderEnvelopeRequest,
    'faultProbabilityByKind' | 'perLocationOverrides'
  >;
  readonly scenarios: ReadonlyArray<{ readonly id: string; readonly noise: Noise }>;
  readonly maximumIndependentDecoderWorkPerScenario: number;
  readonly maximumAggregateDeclaredDecoderWork: number;
  readonly maximumDetectorRecords: number;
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
type Proof = {
  id: string;
  decoder: AbstractCssRepeatedFaultDecoderEnvelopeReport;
  replay: ReturnType<typeof verifyAbstractCssRepeatedFaultDecoderEnvelope>;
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
  if (
    !safe(S, 1, 8) ||
    new Set(r.scenarios.map((x) => x.id)).size !== S ||
    r.scenarios.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        Object.keys(x.noise).some(
          (key) => !['faultProbabilityByKind', 'perLocationOverrides'].includes(key),
        ),
    ) ||
    'faultProbabilityByKind' in r.common ||
    'perLocationOverrides' in r.common ||
    !safe(r.maximumIndependentDecoderWorkPerScenario, 1, 100000000) ||
    !safe(r.maximumAggregateDeclaredDecoderWork, 1, 10000000000) ||
    !safe(r.maximumDetectorRecords, 1, 64) ||
    !safe(r.maximumPolicyWork, 1, 100000000)
  )
    throw new RangeError('Invalid robust decoder scenario or work limits');
  const b = r.common.census,
    budgets = [
      r.common.maximumDecoderWork,
      r.common.maximumIndependentCensusWork,
      r.maximumIndependentDecoderWorkPerScenario,
      b.maximumAggregateOrderWork,
      b.maximumFaultWork,
    ];
  if (
    budgets.some((x) => !safe(x, 1, 100000000)) ||
    S * budgets.reduce((s, v) => s + v, 0) > r.maximumAggregateDeclaredDecoderWork
  )
    throw new RangeError('Original aggregate declared decoder work bound exceeded');
  const proofs: Proof[] = [];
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
  const union = new Map<string, Set<string>>();
  for (const scenario of r.scenarios) {
    const request: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
      ...r.common,
      ...scenario.noise,
    };
    const decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(request),
      replay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
        request,
        decoder,
        r.maximumIndependentDecoderWorkPerScenario,
      );
    proofs.push({ id: scenario.id, decoder, replay });
    if (!decoder.certificate || !replay.certificate)
      return {
        status: 'robust-decoder-scenario-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const d = decoder.certificate,
      map = new Map<string, Map<string, SignedRational>>();
    for (const row of d.rows) {
      const group = new Map(row.cosets.map((x) => [x.coset, f(x.mass)]));
      map.set(row.detector, group);
      const choices = union.get(row.detector) ?? new Set<string>();
      for (const x of group.keys()) choices.add(x);
      union.set(row.detector, choices);
    }
    dictionaries.push(map);
    tails.push(f(d.unexaminedTailMass));
    aware.push(a.sub(one, f(d.optimalLogicalFailureUpper)));
  }
  const records = [...union.entries()]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([detector, choices]) => ({ detector, cosets: [...choices].sort() }));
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
