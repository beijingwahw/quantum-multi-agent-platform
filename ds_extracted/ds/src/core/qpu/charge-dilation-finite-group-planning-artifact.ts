import { createHash } from 'node:crypto';
import type { CanonicalGeneratorCovarianceRequest } from '../../research/canonical-generator-covariance.js';
import {
  certifyChargeDilationTimeLocalGenerator,
  type ChargeDilationTimeLocalGeneratorRequest,
} from '../../research/charge-dilation-time-local-generator.js';
import { verifyChargeDilationTimeLocalGenerator } from '../../research/charge-dilation-time-local-generator-replay.js';
import {
  compileFiniteGroupGeneratorPlanningArtifact,
  type FiniteGroupGeneratorPlanningArtifactRequest,
} from './finite-group-generator-planning-artifact.js';
import { verifyFiniteGroupGeneratorPlanningArtifact } from './finite-group-generator-planning-artifact-replay.js';
export interface ChargeDilationFiniteGroupPlanningArtifactRequest {
  readonly dilation: ChargeDilationTimeLocalGeneratorRequest;
  readonly symmetry: CanonicalGeneratorCovarianceRequest['unitaryGenerators'];
  readonly projectionCaps: Omit<FiniteGroupGeneratorPlanningArtifactRequest, 'model'>;
}
/** Bind a verified finite reduced-channel derivative and inverse to an
 * explicitly authorized symmetry projection; no substituted local generator. */
export function compileChargeDilationFiniteGroupPlanningArtifact(
  input: ChargeDilationFiniteGroupPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-derived-local-generator-finite-group-representation' as const;
  const proof = certifyChargeDilationTimeLocalGenerator(r.dilation);
  const local = verifyChargeDilationTimeLocalGenerator(r.dilation, proof);
  if (!local.certificate)
    return {
      status: 'derived-finite-group-local-generator-withheld' as const,
      scope,
      certificate: null,
    };
  const request: FiniteGroupGeneratorPlanningArtifactRequest = {
    ...r.projectionCaps,
    model: {
      dimension: r.dilation.snapshot.systemCharges.length,
      maxRationalBits: r.dilation.snapshot.maxIntegerBits,
      unitaryGenerators: r.symmetry,
      generatorImages: local.certificate.generatorImages,
    },
  };
  const projection = compileFiniteGroupGeneratorPlanningArtifact(request);
  const replay = verifyFiniteGroupGeneratorPlanningArtifact(request, projection);
  if (!replay.certificate)
    return {
      status: 'derived-finite-group-projection-withheld' as const,
      scope,
      certificate: null,
    };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, local.certificate, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-derived-finite-group-generator-planning' as const,
    scope,
    certificate: {
      admitted: replay.certificate.admitted,
      localGeneratorProof: proof,
      independentLocalReplay: local,
      projectionProof: projection,
      independentProjectionReplay: replay,
      artifactDigest,
      hardwareExecuted: false as const,
      fullPhysicalEvolutionEstablished: false as const,
    },
  };
}
