import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinWeightedFaultProfileArtifact,
  type PackedDualSpinWeightedFaultProfileArtifactRequest,
} from './packed-dual-spin-weighted-fault-profile-artifact.js';
import { verifyPackedDualSpinWeightedFaultProfileArtifact } from './packed-dual-spin-weighted-fault-profile-artifact-replay.js';
import {
  certifyFiniteWeightedFaultRefinement,
  type FiniteWeightedFaultRefinementRequest,
} from '../../research/finite-weighted-fault-refinement.js';
import { verifyFiniteWeightedFaultRefinement } from '../../research/finite-weighted-fault-refinement-replay.js';
export interface PackedDualSpinWeightedFaultRefinementArtifactRequest {
  readonly candidate: PackedDualSpinWeightedFaultProfileArtifactRequest;
  readonly specification: PackedDualSpinWeightedFaultProfileArtifactRequest;
  readonly exclusiveWeightThreshold: number | string | null;
}
/** Compare actual original timed CSS circuit weighted fault profiles
 * whose independently authenticated abstract support identities agree.
 * This is a declared finite effect-cost refinement, not general ZX
 * diagram equality, physical noise, or a prediction of logical failure. */
export function compilePackedDualSpinWeightedFaultRefinementArtifact(
  input: PackedDualSpinWeightedFaultRefinementArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-CSS-declared-weighted-fault-refinement-artifact' as const,
    candidate = compilePackedDualSpinWeightedFaultProfileArtifact(r.candidate),
    candidateReplay = verifyPackedDualSpinWeightedFaultProfileArtifact(r.candidate, candidate),
    specification = compilePackedDualSpinWeightedFaultProfileArtifact(r.specification),
    specificationReplay = verifyPackedDualSpinWeightedFaultProfileArtifact(
      r.specification,
      specification,
    );
  if (
    !candidate.certificate ||
    !candidateReplay.certificate ||
    !specification.certificate ||
    !specificationReplay.certificate
  )
    return {
      status: 'dual-spin-weighted-refinement-source-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const request: FiniteWeightedFaultRefinementRequest = {
      candidate: {
        declaredIdealMapDigest: candidateReplay.certificate.abstractIdealSupportIdentityDigest,
        orderedEffectIds: candidateReplay.certificate.orderedEffectIds,
        profile: candidate.certificate.profileRequest,
      },
      specification: {
        declaredIdealMapDigest: specificationReplay.certificate.abstractIdealSupportIdentityDigest,
        orderedEffectIds: specificationReplay.certificate.orderedEffectIds,
        profile: specification.certificate.profileRequest,
      },
      exclusiveWeightThreshold: r.exclusiveWeightThreshold,
    },
    refinement = certifyFiniteWeightedFaultRefinement(request),
    refinementReplay = verifyFiniteWeightedFaultRefinement(request, refinement);
  if (
    !refinementReplay.certificate ||
    !refinement.certificate ||
    JSON.stringify(refinement.certificate.candidate) !==
      JSON.stringify(candidate.certificate.profile) ||
    JSON.stringify(refinement.certificate.specification) !==
      JSON.stringify(specification.certificate.profile)
  )
    return {
      status: 'dual-spin-weighted-refinement-common-profile-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const result = refinementReplay.certificate,
    certificate = {
      candidate,
      candidateReplay,
      specification,
      specificationReplay,
      request,
      refinement,
      refinementReplay,
      candidateFaultBoundedBySpecification: result.candidateFaultBoundedBySpecification,
      specificationFaultBoundedByCandidate: result.specificationFaultBoundedByCandidate,
      faultEquivalentOnDeclaredModel: result.faultEquivalentOnDeclaredModel,
      fullPhysicalCircuitDistanceEstablished: false as const,
      fullZXEquivalenceEstablished: false as const,
      physicalNoiseProbabilityEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-declared-dual-spin-weighted-fault-refinement-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
