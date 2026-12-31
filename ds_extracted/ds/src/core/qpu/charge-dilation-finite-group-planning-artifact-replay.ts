import { createHash } from 'node:crypto';
import { verifyChargeDilationTimeLocalGenerator } from '../../research/charge-dilation-time-local-generator-replay.js';
import { verifyFiniteGroupGeneratorPlanningArtifact } from './finite-group-generator-planning-artifact-replay.js';
import type { FiniteGroupGeneratorPlanningArtifactRequest } from './finite-group-generator-planning-artifact.js';
import type {
  ChargeDilationFiniteGroupPlanningArtifactRequest,
  compileChargeDilationFiniteGroupPlanningArtifact,
} from './charge-dilation-finite-group-planning-artifact.js';
export type ChargeDilationFiniteGroupPlanningArtifactReport = ReturnType<
  typeof compileChargeDilationFiniteGroupPlanningArtifact
>;
export function verifyChargeDilationFiniteGroupPlanningArtifact(
  input: ChargeDilationFiniteGroupPlanningArtifactRequest,
  claimed: ChargeDilationFiniteGroupPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  const local = verifyChargeDilationTimeLocalGenerator(r.dilation, c.localGeneratorProof);
  if (!local.certificate) return mismatch('derived generator proof withheld');
  const request: FiniteGroupGeneratorPlanningArtifactRequest = {
    ...r.projectionCaps,
    model: {
      dimension: r.dilation.snapshot.systemCharges.length,
      maxRationalBits: r.dilation.snapshot.maxIntegerBits,
      unitaryGenerators: r.symmetry,
      generatorImages: local.certificate.generatorImages,
    },
  };
  const replay = verifyFiniteGroupGeneratorPlanningArtifact(request, c.projectionProof);
  if (!replay.certificate) return mismatch('derived group projection proof withheld');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, local.certificate, replay.certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-derived-finite-group-generator-planning') ||
    !Object.is(p.scope, 'verified-derived-local-generator-finite-group-representation') ||
    JSON.stringify([
      c.admitted,
      c.independentLocalReplay,
      c.independentProjectionReplay,
      c.artifactDigest,
      c.hardwareExecuted,
      c.fullPhysicalEvolutionEstablished,
    ]) !==
      JSON.stringify([replay.certificate.admitted, local, replay, artifactDigest, false, false])
  )
    return mismatch('derived generator projection or scope binding mismatch');
  return {
    status: 'verified-derived-finite-group-generator-planning' as const,
    certificate: {
      admitted: replay.certificate.admitted,
      metrics: replay.certificate.metrics,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
