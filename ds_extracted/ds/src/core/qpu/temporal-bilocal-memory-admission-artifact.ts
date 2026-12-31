import { createHash } from 'node:crypto';
import {
  certifyTemporalBilocalJointConfidence,
  type TemporalBilocalJointConfidenceRequest,
} from '../../research/temporal-bilocal-joint-confidence.js';
import { verifyTemporalBilocalJointConfidence } from '../../research/temporal-bilocal-joint-confidence-replay.js';
export interface TemporalBilocalMemoryAdmissionArtifactRequest {
  readonly model: TemporalBilocalJointConfidenceRequest;
  readonly minimumConditionallyRankCertifiedMemories: number;
  readonly requireBothParityWitness: boolean;
}
/** Planning-only admission based on explicit simultaneous confidence
 * and declared-device assumptions. Do not infer a memory channel or
 * operational quantum advantage from dimension witnesses. */
export function compileTemporalBilocalMemoryAdmissionArtifact(
  input: TemporalBilocalMemoryAdmissionArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-conditional-temporal-bilocal-memory-admission' as const;
  if (
    !Number.isSafeInteger(r.minimumConditionallyRankCertifiedMemories) ||
    r.minimumConditionallyRankCertifiedMemories < 0 ||
    r.minimumConditionallyRankCertifiedMemories > 2 ||
    typeof r.requireBothParityWitness !== 'boolean'
  )
    throw new RangeError('Invalid temporal memory admission target');
  const proof = certifyTemporalBilocalJointConfidence(r.model),
    v = verifyTemporalBilocalJointConfidence(r.model, proof);
  if (!v.certificate || !proof.certificate)
    return {
      status: 'temporal-memory-joint-confidence-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    rejections = [];
  if (!c.assumptionsSufficient) rejections.push('declared-device-assumptions-incomplete');
  if (c.conditionallyRankCertifiedMemories < r.minimumConditionallyRankCertifiedMemories)
    rejections.push('conditional-rank-count');
  if (r.requireBothParityWitness && !c.conditionallyParityCertifiesBothMemories)
    rejections.push('conditional-bilocal-parity-witness');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, rejections]))
    .digest('hex');
  return {
    status: 'compiled-verified-temporal-bilocal-memory-admission' as const,
    scope,
    certificate: {
      admitted: rejections.length === 0,
      rejections,
      jointProof: proof,
      independentJointReplay: v,
      artifactDigest,
      deviceAssumptionsIndependentlyEstablished: false as const,
      unknownQuantumStateStorageChannelCertified: false as const,
      hardwareExecuted: false as const,
    },
  };
}
