import { createHash } from 'node:crypto';
import {
  certifyChargeDilationTimeLocalGenerator,
  type ChargeDilationTimeLocalGeneratorRequest,
} from '../../research/charge-dilation-time-local-generator.js';
import { verifyChargeDilationTimeLocalGenerator } from '../../research/charge-dilation-time-local-generator-replay.js';
import {
  compileChargeCanonicalGeneratorPlanningArtifact,
  type ChargeCanonicalGeneratorPlanningArtifactRequest,
} from './charge-canonical-generator-planning-artifact.js';
import { verifyChargeCanonicalGeneratorPlanningArtifact } from './charge-canonical-generator-planning-artifact-replay.js';
export interface ChargeDilationLocalGeneratorPlanningArtifactRequest {
  readonly dilation: ChargeDilationTimeLocalGeneratorRequest;
  readonly canonicalCaps: Omit<ChargeCanonicalGeneratorPlanningArtifactRequest, 'model'>;
}
/** Bind the actual verified finite reduced-channel Jacobian and inverse
 * to canonical charge-sector coefficient planning. No independent
 * user-supplied generator can silently replace the derived snapshot. */
export function compileChargeDilationLocalGeneratorPlanningArtifact(
  input: ChargeDilationLocalGeneratorPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-derived-charge-dilation-local-generator-planning' as const,
    proof = certifyChargeDilationTimeLocalGenerator(r.dilation),
    v = verifyChargeDilationTimeLocalGenerator(r.dilation, proof);
  if (!v.certificate)
    return {
      status: 'charge-dilation-planning-local-generator-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const s = r.dilation.snapshot,
    request = {
      ...r.canonicalCaps,
      model: {
        dimension: s.systemCharges.length,
        charges: s.systemCharges,
        generatorImages: v.certificate.generatorImages,
        maxIntegerBits: s.maxIntegerBits,
      },
    },
    canonical = compileChargeCanonicalGeneratorPlanningArtifact(request),
    replay = verifyChargeCanonicalGeneratorPlanningArtifact(request, canonical);
  if (!replay.certificate)
    return {
      status: 'charge-dilation-planning-canonical-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-charge-dilation-local-generator-planning' as const,
    scope,
    certificate: {
      admitted: replay.certificate.admitted,
      localGeneratorProof: proof,
      independentLocalGeneratorReplay: v,
      canonicalPlanningProof: canonical,
      independentCanonicalPlanningReplay: replay,
      artifactDigest,
      fullPhysicalEvolutionEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
