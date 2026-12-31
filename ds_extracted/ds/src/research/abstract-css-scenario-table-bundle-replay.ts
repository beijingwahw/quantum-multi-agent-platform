import { createHash } from 'node:crypto';
import {
  verifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeReport,
} from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type {
  AbstractCssScenarioTableBundleRequest,
  AbstractCssVerifiedScenarioTableProof,
  compileAbstractCssScenarioTableBundle,
} from './abstract-css-scenario-table-bundle.js';
export type AbstractCssScenarioTableBundleReport = ReturnType<
  typeof compileAbstractCssScenarioTableBundle
>;
export function verifyAbstractCssScenarioTableBundle(
  input: AbstractCssScenarioTableBundleRequest,
  claimed: AbstractCssScenarioTableBundleReport,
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
    const S = r.scenarios.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(S, 1, 8) ||
      c.proofs.length !== S ||
      new Set(r.scenarios.map((x) => x.id)).size !== S ||
      r.scenarios.some(
        (x) =>
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          Object.keys(x.noise).some(
            (k) =>
              ![
                'faultProbabilityByKind',
                'perLocationOverrides',
                'conditionalPauliProbabilitiesByKind',
                'perLocationConditionalPauliProbabilities',
                'correlatedLocationPairs',
              ].includes(k),
          ),
      ) ||
      'faultProbabilityByKind' in r.common ||
      'perLocationOverrides' in r.common ||
      'conditionalPauliProbabilitiesByKind' in r.common ||
      'perLocationConditionalPauliProbabilities' in r.common ||
      'correlatedLocationPairs' in r.common ||
      !safe(r.maximumIndependentDecoderWorkPerScenario, 1, 100000000) ||
      !safe(r.maximumAggregateDeclaredDecoderWork, 1, 10000000000) ||
      !safe(r.maximumDetectorRecords, 1, 64)
    )
      return mismatch('Original scenario table population or work bounds invalid');
    const b = r.common.census,
      budgets = [
        r.common.maximumDecoderWork,
        r.common.maximumIndependentCensusWork,
        r.maximumIndependentDecoderWorkPerScenario,
        b.maximumAggregateOrderWork,
        b.maximumFaultWork,
      ],
      aggregateDeclaredWork = S * budgets.reduce((s, v) => s + v, 0);
    if (
      budgets.some((x) => !safe(x, 1, 100000000)) ||
      aggregateDeclaredWork > r.maximumAggregateDeclaredDecoderWork
    )
      return mismatch('Original aggregate decoder work bound exceeded');
    const proofs: AbstractCssVerifiedScenarioTableProof[] = [],
      tables: Array<
        NonNullable<AbstractCssRepeatedFaultDecoderEnvelopeReport['certificate']>['rows']
      > = [];
    for (const [i, s] of r.scenarios.entries()) {
      const q = c.proofs[i]!,
        replay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
          { ...r.common, ...s.noise },
          q.decoder,
          r.maximumIndependentDecoderWorkPerScenario,
        );
      if (
        q.id !== s.id ||
        !q.decoder.certificate ||
        !replay.certificate ||
        JSON.stringify(replay) !== JSON.stringify(q.replay)
      )
        return mismatch('Original decoder scenario proof replay differs');
      proofs.push({ id: s.id, decoder: q.decoder, replay });
      tables.push(q.decoder.certificate.rows);
    }
    const detectors = [...new Set(tables.flatMap((t) => t.map((x) => x.detector)))].sort((x, y) =>
      x.localeCompare(y),
    );
    if (detectors.length > r.maximumDetectorRecords)
      return mismatch('Original observed detector record population cap exceeded');
    const records = detectors.map((detector) => ({
        detector,
        cosets: [
          ...new Set(
            tables.flatMap(
              (t) => t.find((x) => x.detector === detector)?.cosets.map((x) => x.coset) ?? [],
            ),
          ),
        ].sort(),
      })),
      expected = {
        proofs,
        records,
        aggregateDeclaredWork,
        commonCircuitModelPreserved: true as const,
        policyOptimumEstablished: false as const,
        physicalNoiseCalibrationEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-declared-CSS-scenario-table-bundle') ||
      !Object.is(
        p.scope,
        'finite-declared-repeated-CSS-common-model-scenario-detector-coset-table-bundle',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original common scenario table proof or union records differs');
    return {
      status: 'verified-declared-CSS-scenario-table-bundle' as const,
      certificate: {
        artifactDigest: digest,
        records,
        commonCircuitModelPreserved: true as const,
        policyOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
