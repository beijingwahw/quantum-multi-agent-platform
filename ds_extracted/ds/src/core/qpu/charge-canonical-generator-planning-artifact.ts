import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  certifyChargeCovariantCanonicalKossakowski,
  type ChargeCovariantCanonicalKossakowskiRequest,
} from '../../research/charge-covariant-canonical-kossakowski.js';
import { verifyChargeCovariantCanonicalKossakowski } from '../../research/charge-covariant-canonical-kossakowski-replay.js';
export interface ChargeCanonicalGeneratorPlanningArtifactRequest {
  readonly model: ChargeCovariantCanonicalKossakowskiRequest;
  readonly requireChargeCovariance: boolean;
  readonly requireInstantaneousPositiveSemidefinite: boolean;
  readonly maximumCoefficientSlots: number;
  readonly maximumNonzeroCoefficients: number;
}
/** Exact finite planning artifact for canonical generator coefficient
 * representation under declared covariance and instantaneous positivity
 * requirements. Block storage is admitted only after covariance proof;
 * no physical dynamical family or timestep circuit is inferred. */
export function compileChargeCanonicalGeneratorPlanningArtifact(
  input: ChargeCanonicalGeneratorPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-charge-canonical-generator-resource-planning' as const;
  if (
    typeof r.requireChargeCovariance !== 'boolean' ||
    typeof r.requireInstantaneousPositiveSemidefinite !== 'boolean' ||
    [r.maximumCoefficientSlots, r.maximumNonzeroCoefficients].some(
      (x) => !Number.isSafeInteger(x) || x < 0,
    )
  )
    throw new RangeError('Invalid charge generator resource caps');
  const proof = certifyChargeCovariantCanonicalKossakowski(r.model),
    v = verifyChargeCovariantCanonicalKossakowski(r.model, proof),
    c = proof.certificate;
  if (!v.certificate || !c)
    return {
      status: 'charge-canonical-generator-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(r.model.maxIntegerBits),
    groups = new Map<number, number>();
  for (const b of c.tracelessBasis) groups.set(b.gap, (groups.get(b.gap) ?? 0) + 1);
  const sectors = [...groups]
      .sort(([a], [b]) => a - b)
      .map(([chargeGap, dimension]) => ({ chargeGap, dimension })),
    D = c.tracelessBasis.length,
    fullSlots = D * D,
    blockSlots = sectors.reduce((s, x) => s + x.dimension * x.dimension, 0),
    nonzero = c.kossakowskiCoefficients.reduce(
      (s, row) =>
        s +
        row.filter((x) => {
          const a = A.pc(x);
          return a.re.n !== 0n || a.im.n !== 0n;
        }).length,
      0,
    ),
    chosenSlots = v.certificate.chargeCovarianceEstablished ? blockSlots : fullSlots,
    metrics = {
      sectors,
      fullCoefficientSlots: fullSlots,
      verifiedChargeBlockCoefficientSlots: v.certificate.chargeCovarianceEstablished
        ? blockSlots
        : null,
      selectedCoefficientSlots: chosenSlots,
      nonzeroCoefficients: nonzero,
    },
    rejections = [];
  if (r.requireChargeCovariance && !v.certificate.chargeCovarianceEstablished)
    rejections.push('charge-covariance');
  if (r.requireInstantaneousPositiveSemidefinite && !v.certificate.kossakowskiPositiveSemidefinite)
    rejections.push('instantaneous-Kossakowski-positivity');
  if (chosenSlots > r.maximumCoefficientSlots) rejections.push('coefficient-storage-cap');
  if (nonzero > r.maximumNonzeroCoefficients) rejections.push('nonzero-coefficient-cap');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, metrics, rejections]))
    .digest('hex');
  return {
    status: 'compiled-verified-charge-canonical-generator-planning' as const,
    scope,
    certificate: {
      admitted: rejections.length === 0,
      rejections,
      metrics,
      canonicalProof: proof,
      independentCanonicalReplay: v,
      artifactDigest,
      fullPhysicalEvolutionEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
