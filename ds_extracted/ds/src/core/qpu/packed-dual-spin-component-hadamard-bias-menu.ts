import { createHash } from 'node:crypto';
import { validateDeclaredDecoderMenuNoise } from './declared-decoder-menu-noise.js';
import {
  boundedComplexRational,
  type SignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  certifyAbstractCssComponentHadamardDeformation,
  type AbstractCssComponentHadamardDeformationRequest,
} from '../../research/abstract-css-component-hadamard-deformation.js';
import {
  verifyAbstractCssComponentHadamardDeformation,
  type AbstractCssComponentHadamardDeformationReport,
} from '../../research/abstract-css-component-hadamard-deformation-replay.js';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from './packed-dual-spin-decoder-envelope-artifact.js';
import {
  verifyPackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactReport,
} from './packed-dual-spin-decoder-envelope-artifact-replay.js';
export interface PackedDualSpinComponentHadamardBiasMenuRequest {
  readonly original: PackedDualSpinRepeatedFaultArtifactRequest;
  readonly noise: Omit<
    PackedDualSpinDecoderEnvelopeArtifactRequest['noise'],
    | 'perLocationOverrides'
    | 'perLocationConditionalPauliProbabilities'
    | 'heraldedFaultLocationIds'
    | 'correlatedLocationPairs'
  >;
  readonly maximumDeclaredOptimalLogicalFailure: PackedDualSpinDecoderEnvelopeArtifactRequest['maximumDeclaredOptimalLogicalFailure'];
  readonly maximumIndependentDecoderWork: number;
  readonly maximumIndependentOrderWork: number;
  readonly maximumIndependentSymplecticWork: number;
  readonly maximumAggregateDeclaredWork: number;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly flippedDataIds: readonly string[];
  }>;
}
type Risk = NonNullable<
  ReturnType<typeof verifyPackedDualSpinDecoderEnvelopeArtifact>['certificate']
>['risk'];
type Proof = {
  id: string;
  deformation: AbstractCssComponentHadamardDeformationReport;
  deformationReplay: ReturnType<typeof verifyAbstractCssComponentHadamardDeformation>;
  decoder: PackedDualSpinDecoderEnvelopeArtifactReport | null;
  decoderReplay: ReturnType<typeof verifyPackedDualSpinDecoderEnvelopeArtifact> | null;
};
type Row = {
  id: string;
  classification: string;
  risk: Risk | null;
  resources:
    | NonNullable<
        ReturnType<typeof verifyPackedDualSpinDecoderEnvelopeArtifact>['certificate']
      >['repeatedResources']
    | null;
};
/** Actual declared original timed dual-rail model transformed only by
 * verified connected CSS component H frames; optimize the declared risk
 * upper envelope over finite candidate masks, not physical gate overhead. */
export function selectPackedDualSpinComponentHadamardBiasMenu(
  input: PackedDualSpinComponentHadamardBiasMenuRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-CSS-component-Hadamard-declared-bias-risk-menu' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max,
    n = r.candidates.length;
  if (
    !safe(n, 1, 16) ||
    new Set(r.candidates.map((x) => x.id)).size !== n ||
    r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
    'perLocationOverrides' in r.noise ||
    'perLocationConditionalPauliProbabilities' in r.noise ||
    !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
    !safe(r.maximumIndependentOrderWork, 1, 10000000) ||
    !safe(r.maximumIndependentSymplecticWork, 1, 100000000) ||
    !safe(r.noise.maximumDecoderWork, 1, 100000000) ||
    !safe(r.maximumAggregateDeclaredWork, 1, 10000000000)
  )
    throw new RangeError('Invalid original component H bias menu work or noise model');
  validateDeclaredDecoderMenuNoise(r.noise, r.maximumDeclaredOptimalLogicalFailure);
  const b = r.original,
    t = b.syndrome.timing,
    budgets = [
      b.maximumFaultWork,
      b.maximumIndependentFaultWork,
      b.maximumAggregateOrderWork,
      b.syndrome.maximumIndependentTimingWork,
      b.syndrome.maximumAbstractObservableWork,
      b.syndrome.maximumIndependentAbstractWork,
      t.maximumSearchWork,
      t.maximumIndependentReadoutWork,
      ...t.readouts.flatMap((x) => [
        x.maximumMatchingWork,
        x.maximumIndependentPlacementWork,
        x.placement.maximumWork,
      ]),
    ];
  if (budgets.some((x) => !safe(x, 1, 100000000)))
    throw new RangeError('Invalid original dual rail work bound');
  const aggregate =
    (n + 1) * budgets.reduce((s, v) => s + v, 0) +
    n *
      (r.noise.maximumDecoderWork +
        r.maximumIndependentDecoderWork +
        2 * r.maximumIndependentOrderWork +
        r.maximumIndependentSymplecticWork);
  if (aggregate > r.maximumAggregateDeclaredWork)
    throw new RangeError('Original component H bias aggregate declared work exceeded');
  const original = compilePackedDualSpinRepeatedFaultArtifact(r.original),
    originalReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.original, original);
  if (!original.certificate?.syndrome.certificate || !originalReplay.certificate)
    return {
      status: 'component-H-bias-original-timed-resource-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const m = original.certificate.syndrome.certificate.syndromeModel,
    proofs: Proof[] = [],
    rows: Row[] = [],
    a = boundedComplexRational(r.noise.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  let best: Row | null = null;
  for (const x of r.candidates) {
    const request: AbstractCssComponentHadamardDeformationRequest = {
        syndrome: m,
        flippedDataIds: x.flippedDataIds,
        maximumIndependentOrderWork: r.maximumIndependentOrderWork,
        maximumIndependentSymplecticWork: r.maximumIndependentSymplecticWork,
      },
      deformation = certifyAbstractCssComponentHadamardDeformation(request),
      deformationReplay = verifyAbstractCssComponentHadamardDeformation(request, deformation);
    if (!deformation.certificate || !deformationReplay.certificate) {
      proofs.push({ id: x.id, deformation, deformationReplay, decoder: null, decoderReplay: null });
      rows.push({
        id: x.id,
        classification: 'component-Hadamard-abstract-deformation-withheld',
        risk: null,
        resources: null,
      });
      continue;
    }
    const flips = new Set(x.flippedDataIds),
      flipChecks = new Set(deformation.certificate.flippedCheckIds),
      timing = r.original.syndrome.timing,
      transformed: PackedDualSpinRepeatedFaultArtifactRequest = {
        ...r.original,
        syndrome: {
          ...r.original.syndrome,
          timing: {
            ...timing,
            checkOrders: timing.checkOrders.map((ch) => ({
              ...ch,
              basis: flipChecks.has(ch.checkId)
                ? ch.basis === 'X'
                  ? ('Z' as const)
                  : ('X' as const)
                : ch.basis,
            })),
            dataOrders: timing.dataOrders.map((d) => ({
              ...d,
              initialBasis: flips.has(d.dataId)
                ? d.initialBasis === 'X'
                  ? ('Z' as const)
                  : ('X' as const)
                : d.initialBasis,
            })),
          },
        },
      };
    const decoderRequest = {
        repeated: transformed,
        noise: r.noise,
        maximumDeclaredOptimalLogicalFailure: r.maximumDeclaredOptimalLogicalFailure,
        maximumIndependentDecoderWork: r.maximumIndependentDecoderWork,
      },
      decoder = compilePackedDualSpinDecoderEnvelopeArtifact(decoderRequest),
      decoderReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(decoderRequest, decoder);
    proofs.push({ id: x.id, deformation, deformationReplay, decoder, decoderReplay });
    const actual = decoder.certificate?.repeated.certificate.syndrome.certificate.syndromeModel;
    if (
      !decoderReplay.certificate ||
      !actual ||
      JSON.stringify(actual) !== JSON.stringify(deformationReplay.certificate.transformed)
    ) {
      rows.push({
        id: x.id,
        classification: 'transformed-timing-or-decoder-model-withheld',
        risk: null,
        resources: null,
      });
      continue;
    }
    const risk = decoderReplay.certificate.risk,
      resources = decoderReplay.certificate.repeatedResources,
      row = { id: x.id, classification: risk.classification, risk, resources };
    rows.push(row);
    if (risk.classification === 'declared-model-risk-cap-certified') {
      if (
        !best?.risk ||
        cmp(f(risk.upper), f(best.risk.upper)) < 0n ||
        (cmp(f(risk.upper), f(best.risk.upper)) === 0n &&
          resources.packedDotCount < best.resources!.packedDotCount)
      )
        best = row;
    }
  }
  const selectedId = best?.id ?? null,
    allDominated = best?.risk
      ? rows.every(
          (row) =>
            row.id === best.id ||
            (row.risk !== null && cmp(f(best.risk!.upper), f(row.risk.lower)) <= 0n),
        )
      : false;
  const certificate = {
    original,
    originalReplay,
    proofs,
    rows,
    selectedId,
    minimumCertifiedUpperEnvelopeAmongVerifiedCandidatesEstablished: selectedId !== null,
    declaredModelRiskMinimumAmongAllCandidatesEstablished: allDominated,
    aggregateDeclaredWork: aggregate,
    physicalBasisChangeOverheadEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'verified-declared-dual-spin-component-Hadamard-bias-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
