import { createHash } from 'node:crypto';
import { verifyPackedDualSpinWeightedFaultProfileArtifact } from './packed-dual-spin-weighted-fault-profile-artifact-replay.js';
import { verifyFiniteWeightedFaultRefinement } from '../../research/finite-weighted-fault-refinement-replay.js';
import type {
  PackedDualSpinWeightedFaultRefinementArtifactRequest,
  compilePackedDualSpinWeightedFaultRefinementArtifact,
} from './packed-dual-spin-weighted-fault-refinement-artifact.js';
export type PackedDualSpinWeightedFaultRefinementArtifactReport = ReturnType<
  typeof compilePackedDualSpinWeightedFaultRefinementArtifact
>;
export function verifyPackedDualSpinWeightedFaultRefinementArtifact(
  input: PackedDualSpinWeightedFaultRefinementArtifactRequest,
  claimed: PackedDualSpinWeightedFaultRefinementArtifactReport,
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
    const candidateReplay = verifyPackedDualSpinWeightedFaultProfileArtifact(
        r.candidate,
        c.candidate,
      ),
      specificationReplay = verifyPackedDualSpinWeightedFaultProfileArtifact(
        r.specification,
        c.specification,
      );
    if (
      !candidateReplay.certificate ||
      !specificationReplay.certificate ||
      Object.is(c.candidate.certificate, null) ||
      Object.is(c.candidate.certificate, undefined) ||
      Object.is(c.specification.certificate, null) ||
      Object.is(c.specification.certificate, undefined) ||
      JSON.stringify(candidateReplay) !== JSON.stringify(c.candidateReplay) ||
      JSON.stringify(specificationReplay) !== JSON.stringify(c.specificationReplay)
    )
      return mismatch(
        'Original independently verified candidate or specification timed CSS profile differs',
      );
    const request = {
      candidate: {
        declaredIdealMapDigest: candidateReplay.certificate.abstractIdealSupportIdentityDigest,
        orderedEffectIds: candidateReplay.certificate.orderedEffectIds,
        profile: c.candidate.certificate.profileRequest,
      },
      specification: {
        declaredIdealMapDigest: specificationReplay.certificate.abstractIdealSupportIdentityDigest,
        orderedEffectIds: specificationReplay.certificate.orderedEffectIds,
        profile: c.specification.certificate.profileRequest,
      },
      exclusiveWeightThreshold: r.exclusiveWeightThreshold,
    };
    if (
      JSON.stringify(request) !== JSON.stringify(c.request) ||
      Object.is(c.refinement.certificate, null) ||
      Object.is(c.refinement.certificate, undefined) ||
      JSON.stringify(c.refinement.certificate.candidate) !==
        JSON.stringify(c.candidate.certificate.profile) ||
      JSON.stringify(c.refinement.certificate.specification) !==
        JSON.stringify(c.specification.certificate.profile)
    )
      return mismatch('Original weighted refinement inputs or profile proofs differ');
    const refinementReplay = verifyFiniteWeightedFaultRefinement(request, c.refinement);
    if (
      !refinementReplay.certificate ||
      JSON.stringify(refinementReplay) !== JSON.stringify(c.refinementReplay)
    )
      return mismatch(
        'Original independently verified declared directional fault refinement differs',
      );
    const result = refinementReplay.certificate,
      expected = {
        candidate: c.candidate,
        candidateReplay,
        specification: c.specification,
        specificationReplay,
        request,
        refinement: c.refinement,
        refinementReplay,
        candidateFaultBoundedBySpecification: result.candidateFaultBoundedBySpecification,
        specificationFaultBoundedByCandidate: result.specificationFaultBoundedByCandidate,
        faultEquivalentOnDeclaredModel: result.faultEquivalentOnDeclaredModel,
        fullPhysicalCircuitDistanceEstablished: false as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-weighted-fault-refinement-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-CSS-declared-weighted-fault-refinement-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original timed weighted fault refinement or scope differs');
    return {
      status: 'verified-declared-dual-spin-weighted-fault-refinement-artifact' as const,
      certificate: {
        artifactDigest: digest,
        candidateFaultBoundedBySpecification: expected.candidateFaultBoundedBySpecification,
        specificationFaultBoundedByCandidate: expected.specificationFaultBoundedByCandidate,
        faultEquivalentOnDeclaredModel: expected.faultEquivalentOnDeclaredModel,
        fullPhysicalCircuitDistanceEstablished: false as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
