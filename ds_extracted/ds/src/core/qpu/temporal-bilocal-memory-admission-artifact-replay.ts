import { createHash } from 'node:crypto';
import { verifyTemporalBilocalJointConfidence } from '../../research/temporal-bilocal-joint-confidence-replay.js';
import type {
  TemporalBilocalMemoryAdmissionArtifactRequest,
  compileTemporalBilocalMemoryAdmissionArtifact,
} from './temporal-bilocal-memory-admission-artifact.js';
export type TemporalBilocalMemoryAdmissionArtifactReport = ReturnType<
  typeof compileTemporalBilocalMemoryAdmissionArtifact
>;
/** Independently replay simultaneous confidence and required rank/parity
 * admission flags without the producer, then verify exact request digest. */
export function verifyTemporalBilocalMemoryAdmissionArtifact(
  input: TemporalBilocalMemoryAdmissionArtifactRequest,
  claimed: TemporalBilocalMemoryAdmissionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.minimumConditionallyRankCertifiedMemories) ||
    r.minimumConditionallyRankCertifiedMemories < 0 ||
    r.minimumConditionallyRankCertifiedMemories > 2 ||
    typeof r.requireBothParityWitness !== 'boolean'
  )
    throw new RangeError('Invalid temporal admission replay target');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyTemporalBilocalJointConfidence(r.model, c.jointProof),
    proof = c.jointProof.certificate;
  if (!v.certificate || Object.is(proof, null))
    return mismatch('simultaneous temporal evidence withheld');
  const rejections = [
      ...(!proof.assumptionsSufficient ? ['declared-device-assumptions-incomplete'] : []),
      ...(proof.conditionallyRankCertifiedMemories < r.minimumConditionallyRankCertifiedMemories
        ? ['conditional-rank-count']
        : []),
      ...(r.requireBothParityWitness && !proof.conditionallyParityCertifiesBothMemories
        ? ['conditional-bilocal-parity-witness']
        : []),
    ],
    admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, rejections]))
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-temporal-bilocal-memory-admission') ||
    !Object.is(p.scope, 'verified-conditional-temporal-bilocal-memory-admission') ||
    JSON.stringify([
      c.admitted,
      c.rejections,
      c.independentJointReplay,
      c.artifactDigest,
      c.deviceAssumptionsIndependentlyEstablished,
      c.unknownQuantumStateStorageChannelCertified,
      c.hardwareExecuted,
    ]) !== JSON.stringify([admitted, rejections, v, artifactDigest, false, false, false])
  )
    return mismatch('joint conditional memory admission or digest differs');
  return {
    status: 'verified-temporal-bilocal-memory-admission' as const,
    certificate: { admitted, rejections, artifactDigest, hardwareExecuted: false as const },
  };
}
