import { createHash } from 'node:crypto';
import { verifyChargeDilationTimeLocalGenerator } from '../../research/charge-dilation-time-local-generator-replay.js';
import { verifyChargeCanonicalGeneratorPlanningArtifact } from './charge-canonical-generator-planning-artifact-replay.js';
import type {
  ChargeDilationLocalGeneratorPlanningArtifactRequest,
  compileChargeDilationLocalGeneratorPlanningArtifact,
} from './charge-dilation-local-generator-planning-artifact.js';
export type ChargeDilationLocalGeneratorPlanningArtifactReport = ReturnType<
  typeof compileChargeDilationLocalGeneratorPlanningArtifact
>;
/** Verify the exact reduced derivative/inverse, regenerate the precise
 * generator request and independently replay canonical resource
 * admission; reject substitution of an unrelated declared generator. */
export function verifyChargeDilationLocalGeneratorPlanningArtifact(
  input: ChargeDilationLocalGeneratorPlanningArtifactRequest,
  claimed: ChargeDilationLocalGeneratorPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyChargeDilationTimeLocalGenerator(r.dilation, c.localGeneratorProof);
  if (!v.certificate) return mismatch('exact derived generator replay withheld');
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
    replay = verifyChargeCanonicalGeneratorPlanningArtifact(request, c.canonicalPlanningProof);
  if (!replay.certificate) return mismatch('derived canonical coefficient plan replay withheld');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, v.certificate, replay.certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-charge-dilation-local-generator-planning') ||
    !Object.is(p.scope, 'verified-derived-charge-dilation-local-generator-planning') ||
    JSON.stringify([
      c.admitted,
      c.independentLocalGeneratorReplay,
      c.independentCanonicalPlanningReplay,
      c.artifactDigest,
      c.fullPhysicalEvolutionEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([replay.certificate.admitted, v, replay, artifactDigest, false, false])
  )
    return mismatch('derived generator admission or digest differs');
  return {
    status: 'verified-charge-dilation-local-generator-planning' as const,
    certificate: {
      admitted: replay.certificate.admitted,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
