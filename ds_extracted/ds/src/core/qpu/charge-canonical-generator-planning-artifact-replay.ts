import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyChargeCovariantCanonicalKossakowski } from '../../research/charge-covariant-canonical-kossakowski-replay.js';
import type {
  ChargeCanonicalGeneratorPlanningArtifactRequest,
  compileChargeCanonicalGeneratorPlanningArtifact,
} from './charge-canonical-generator-planning-artifact.js';
export type ChargeCanonicalGeneratorPlanningArtifactReport = ReturnType<
  typeof compileChargeCanonicalGeneratorPlanningArtifact
>;
/** Independently verify canonical generator reconstruction, count actual
 * equal-gap coefficient slots and nonzeros, and apply all resource and
 * instantaneous positivity caps without the planning producer. */
export function verifyChargeCanonicalGeneratorPlanningArtifact(
  input: ChargeCanonicalGeneratorPlanningArtifactRequest,
  claimed: ChargeCanonicalGeneratorPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    typeof r.requireChargeCovariance !== 'boolean' ||
    typeof r.requireInstantaneousPositiveSemidefinite !== 'boolean' ||
    [r.maximumCoefficientSlots, r.maximumNonzeroCoefficients].some(
      (x) => !Number.isSafeInteger(x) || x < 0,
    )
  )
    throw new RangeError('Invalid charge resource replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyChargeCovariantCanonicalKossakowski(r.model, c.canonicalProof),
    source = c.canonicalProof.certificate;
  if (!v.certificate || Object.is(source, null))
    return mismatch('canonical generator proof withheld');
  const A = boundedComplexRational(r.model.maxIntegerBits),
    gaps = source.tracelessBasis.map((x) => x.gap),
    D = gaps.length,
    sectors = [...new Set(gaps)]
      .sort((a, b) => a - b)
      .map((chargeGap) => ({ chargeGap, dimension: gaps.filter((x) => x === chargeGap).length }));
  let blockSlots = 0,
    nonzeroCoefficients = 0;
  for (let i = 0; i < D; i++)
    for (let j = 0; j < D; j++) {
      if (gaps[i] === gaps[j]) blockSlots++;
      const z = A.pc(source.kossakowskiCoefficients[i]![j]!);
      if (z.re.n || z.im.n) nonzeroCoefficients++;
    }
  const fullCoefficientSlots = D * D,
    verifiedChargeBlockCoefficientSlots = v.certificate.chargeCovarianceEstablished
      ? blockSlots
      : null,
    selectedCoefficientSlots = verifiedChargeBlockCoefficientSlots ?? fullCoefficientSlots,
    metrics = {
      sectors,
      fullCoefficientSlots,
      verifiedChargeBlockCoefficientSlots,
      selectedCoefficientSlots,
      nonzeroCoefficients,
    },
    rejections = [
      ...(r.requireChargeCovariance && !v.certificate.chargeCovarianceEstablished
        ? ['charge-covariance']
        : []),
      ...(r.requireInstantaneousPositiveSemidefinite &&
      !v.certificate.kossakowskiPositiveSemidefinite
        ? ['instantaneous-Kossakowski-positivity']
        : []),
      ...(selectedCoefficientSlots > r.maximumCoefficientSlots ? ['coefficient-storage-cap'] : []),
      ...(nonzeroCoefficients > r.maximumNonzeroCoefficients ? ['nonzero-coefficient-cap'] : []),
    ],
    admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, metrics, rejections]))
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-charge-canonical-generator-planning') ||
    !Object.is(p.scope, 'verified-charge-canonical-generator-resource-planning') ||
    JSON.stringify([
      c.admitted,
      c.rejections,
      c.metrics,
      c.independentCanonicalReplay,
      c.artifactDigest,
      c.fullPhysicalEvolutionEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([admitted, rejections, metrics, v, artifactDigest, false, false])
  )
    return mismatch('canonical generator resource admission or digest differs');
  return {
    status: 'verified-charge-canonical-generator-planning' as const,
    certificate: {
      admitted,
      metrics,
      rejections,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
