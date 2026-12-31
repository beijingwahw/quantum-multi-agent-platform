import { createHash } from 'node:crypto';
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
  | 'faultProbabilityByKind'
  | 'perLocationOverrides'
  | 'conditionalPauliProbabilitiesByKind'
  | 'perLocationConditionalPauliProbabilities'
  | 'correlatedLocationPairs'
>;
export interface AbstractCssScenarioTableBundleRequest {
  readonly common: Omit<
    AbstractCssRepeatedFaultDecoderEnvelopeRequest,
    | 'faultProbabilityByKind'
    | 'perLocationOverrides'
    | 'conditionalPauliProbabilitiesByKind'
    | 'perLocationConditionalPauliProbabilities'
    | 'correlatedLocationPairs'
  >;
  readonly scenarios: ReadonlyArray<{ readonly id: string; readonly noise: Noise }>;
  readonly maximumIndependentDecoderWorkPerScenario: number;
  readonly maximumAggregateDeclaredDecoderWork: number;
  readonly maximumDetectorRecords: number;
}
export interface AbstractCssVerifiedScenarioTableProof {
  readonly id: string;
  readonly decoder: AbstractCssRepeatedFaultDecoderEnvelopeReport;
  readonly replay: ReturnType<typeof verifyAbstractCssRepeatedFaultDecoderEnvelope>;
}
/** Authenticate a common repeated circuit and a finite detector/coset
 * table for each declared scenario. No exponential policy optimization is
 * required; consumers can choose Bayesian, robust or diagnostic objectives. */
export function compileAbstractCssScenarioTableBundle(
  input: AbstractCssScenarioTableBundleRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-repeated-CSS-common-model-scenario-detector-coset-table-bundle' as const,
    S = r.scenarios.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(S, 1, 8) ||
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
    throw new RangeError('Invalid declared scenario table population or work limits');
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
    throw new RangeError('Original aggregate declared decoder work bound exceeded');
  const proofs: AbstractCssVerifiedScenarioTableProof[] = [],
    union = new Map<string, Set<string>>();
  for (const scenario of r.scenarios) {
    const request: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
        ...r.common,
        ...scenario.noise,
      },
      decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(request),
      replay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
        request,
        decoder,
        r.maximumIndependentDecoderWorkPerScenario,
      );
    if (!decoder.certificate || !replay.certificate)
      return {
        status: 'scenario-table-original-decoder-proof-withheld' as const,
        scope,
        certificate: null,
      };
    proofs.push({ id: scenario.id, decoder, replay });
    for (const row of decoder.certificate.rows) {
      const group = union.get(row.detector) ?? new Set<string>();
      for (const x of row.cosets) group.add(x.coset);
      union.set(row.detector, group);
    }
    if (union.size > r.maximumDetectorRecords)
      return {
        status: 'scenario-table-observed-detector-population-withheld' as const,
        scope,
        certificate: null,
      };
  }
  const records = [...union.entries()]
      .sort((x, y) => x[0].localeCompare(y[0]))
      .map(([detector, cosets]) => ({ detector, cosets: [...cosets].sort() })),
    certificate = {
      proofs,
      records,
      aggregateDeclaredWork,
      commonCircuitModelPreserved: true as const,
      policyOptimumEstablished: false as const,
      physicalNoiseCalibrationEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-verified-declared-CSS-scenario-table-bundle' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
