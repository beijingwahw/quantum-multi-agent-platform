import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  verifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeReport,
} from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type {
  AbstractCssRobustScenarioDecoderRequest,
  optimizeAbstractCssRobustScenarioDecoder,
} from './abstract-css-robust-scenario-decoder.js';
export type AbstractCssRobustScenarioDecoderReport = ReturnType<
  typeof optimizeAbstractCssRobustScenarioDecoder
>;
export function verifyAbstractCssRobustScenarioDecoder(
  input: AbstractCssRobustScenarioDecoderRequest,
  claimed: AbstractCssRobustScenarioDecoderReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      S = r.scenarios.length;
    if (
      !safe(S, 1, 8) ||
      c.proofs.length !== S ||
      new Set(r.scenarios.map((x) => x.id)).size !== S ||
      r.scenarios.some(
        (x) =>
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          Object.keys(x.noise).some(
            (key) =>
              ![
                'faultProbabilityByKind',
                'perLocationOverrides',
                'conditionalPauliProbabilitiesByKind',
                'perLocationConditionalPauliProbabilities',
                'correlatedLocationPairs',
              ].includes(key),
          ),
      ) ||
      'faultProbabilityByKind' in r.common ||
      'perLocationOverrides' in r.common ||
      'conditionalPauliProbabilitiesByKind' in r.common ||
      'perLocationConditionalPauliProbabilities' in r.common ||
      'correlatedLocationPairs' in r.common ||
      !safe(r.maximumIndependentDecoderWorkPerScenario, 1, 100000000) ||
      !safe(r.maximumAggregateDeclaredDecoderWork, 1, 10000000000) ||
      !safe(r.maximumDetectorRecords, 1, 64) ||
      !safe(r.maximumPolicyWork, 1, 100000000)
    )
      return mismatch('Original robust decoder scenario or work caps invalid');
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
      return mismatch('Original aggregate declared decoder work cap exceeded');
    const a = boundedComplexRational(r.common.maxRationalBits),
      one = a.f(1n),
      zero = a.f(0n),
      f = (x: { numerator: string; denominator: string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      min = (x: SignedRational[]) => x.reduce((m, v) => (cmp(v, m) < 0n ? v : m));
    const proofs: typeof c.proofs = [],
      tables: Array<
        NonNullable<AbstractCssRepeatedFaultDecoderEnvelopeReport['certificate']>['rows']
      > = [],
      tails: SignedRational[] = [],
      aware: SignedRational[] = [];
    for (const [i, s] of r.scenarios.entries()) {
      const q = c.proofs[i]!,
        replay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
          { ...r.common, ...s.noise },
          q.decoder,
          r.maximumIndependentDecoderWorkPerScenario,
        );
      if (
        q.id !== s.id ||
        !replay.certificate ||
        !q.decoder.certificate ||
        JSON.stringify(replay) !== JSON.stringify(q.replay)
      )
        return mismatch('Original scenario decoder replay differs');
      const d = q.decoder.certificate;
      proofs.push({ id: s.id, decoder: q.decoder, replay });
      tables.push(d.rows);
      tails.push(f(d.unexaminedTailMass));
      aware.push(a.sub(one, f(d.optimalLogicalFailureUpper)));
    }
    const detectors = [...new Set(tables.flatMap((t) => t.map((row) => row.detector)))].sort(
        (x, y) => x.localeCompare(y),
      ),
      records = detectors.map((detector) => ({
        detector,
        cosets: [
          ...new Set(
            tables.flatMap(
              (t) => t.find((row) => row.detector === detector)?.cosets.map((x) => x.coset) ?? [],
            ),
          ),
        ].sort(),
      }));
    if (records.length > r.maximumDetectorRecords)
      return mismatch('Original robust detector record cap exceeded');
    const total = records.reduce((s, row) => s * BigInt(row.cosets.length), 1n),
      work = total * BigInt(records.length * S + S * 4 + 10);
    if (work > BigInt(r.maximumPolicyWork))
      return mismatch('Original robust recovery policy work cap exceeded');
    const values = records.map((row) =>
      row.cosets.map((coset) =>
        tables.map((t) => {
          const found = t
            .find((x) => x.detector === row.detector)
            ?.cosets.find((x) => x.coset === coset);
          return found ? f(found.mass) : zero;
        }),
      ),
    );
    let best: {
        policy: Array<{ detector: string; coset: string }>;
        truncatedByScenario: Array<ReturnType<typeof serializeSignedRational>>;
        worstTruncated: ReturnType<typeof serializeSignedRational>;
        worstOptimistic: ReturnType<typeof serializeSignedRational>;
      } | null = null,
      lower: SignedRational | null = null,
      optimistic = zero;
    for (let ordinal = 0n; ordinal < total; ordinal++) {
      let q = ordinal;
      const choices = Array<number>(records.length).fill(0);
      for (let i = records.length - 1; i >= 0; i--) {
        const radix = BigInt(records[i]!.cosets.length);
        choices[i] = Number(q % radix);
        q /= radix;
      }
      const sums = Array.from({ length: S }, (_, j) =>
          choices.reduce((sum, digit, i) => a.add(sum, values[i]![digit]![j]!), zero),
        ),
        lo = min(sums),
        hi = min(sums.map((v, j) => a.add(v, tails[j]!)));
      if (cmp(hi, optimistic) > 0n) optimistic = hi;
      if (lower === null || cmp(lo, lower) > 0n) {
        lower = lo;
        best = {
          policy: records.map((row, i) => ({
            detector: row.detector,
            coset: row.cosets[choices[i]!]!,
          })),
          truncatedByScenario: sums.map(serializeSignedRational),
          worstTruncated: serializeSignedRational(lo),
          worstOptimistic: serializeSignedRational(hi),
        };
      }
    }
    if (!best || lower === null) return mismatch('Original policy population unexpectedly empty');
    const expected = {
        proofs,
        records,
        policyCount: String(total),
        requiredPolicyWork: String(work),
        policyPopulationExamined: Number(total),
        selected: best,
        optimalDeterministicWorstCaseFailureLower: serializeSignedRational(a.sub(one, optimistic)),
        optimalDeterministicWorstCaseFailureUpper: serializeSignedRational(a.sub(one, lower)),
        scenarioAwareTruncatedWorstCaseSuccess: serializeSignedRational(min(aware)),
        unexaminedTailByScenario: tails.map(serializeSignedRational),
        scenarioIdentityUnavailableToPolicy: true as const,
        randomizedPolicyOptimumEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-fixed-detector-policy-robust-scenario-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-repeated-CSS-fixed-detector-policy-robust-scenario-envelope',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original fixed shared policy, robust interval or scenario scope differs');
    return {
      status: 'verified-declared-fixed-detector-policy-robust-scenario-envelope' as const,
      certificate: {
        artifactDigest: digest,
        selected: best,
        optimalDeterministicWorstCaseFailureLower:
          expected.optimalDeterministicWorstCaseFailureLower,
        optimalDeterministicWorstCaseFailureUpper:
          expected.optimalDeterministicWorstCaseFailureUpper,
        scenarioIdentityUnavailableToPolicy: true as const,
        randomizedPolicyOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
