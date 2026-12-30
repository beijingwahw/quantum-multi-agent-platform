import { createHash } from 'node:crypto';
import { verifyProjectedLinearNormalizedQueryPlan } from '../../research/projected-linear-normalized-query-plan-replay.js';
import type { ProjectedLinearQueryProxyRequest } from '../../research/projected-linear-query-proxy.js';
import type { compileProjectedLinearPlanningArtifact } from './projected-linear-planning-artifact.js';
export type ProjectedLinearPlanningArtifactReport = ReturnType<
  typeof compileProjectedLinearPlanningArtifact
>;
/** Independent core projected-linear artifact replay binds the exact
 * normalized matrix proof, target vector and term proxies to input. */
export function verifyProjectedLinearPlanningArtifact(
  input: ProjectedLinearQueryProxyRequest,
  claimed: ProjectedLinearPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    verified = verifyProjectedLinearNormalizedQueryPlan(r, c.normalizedPlanProof);
  if (!verified.certificate || Object.is(c.normalizedPlanProof.certificate, null))
    return { status: 'projected-linear-core-plan-replay-withheld' as const, certificate: null };
  const proxy = c.normalizedPlanProof.certificate.queryTermProxy.certificate;
  if (!proxy?.systemProof.certificate)
    return { status: 'projected-linear-core-system-replay-withheld' as const, certificate: null };
  const sys = proxy.systemProof.certificate,
    terms = {
      originalProjectionProbability: sys.originalProjectionProbability,
      amplifiedProjectionProbability: sys.amplifiedProjectionProbability,
      additiveMatrixTermUpper: proxy.additiveMatrixTermUpper,
      initialStateTermUpper: proxy.initialStateTermUpper,
      directMultiplicityTermUpper: proxy.directMultiplicityTermUpper,
    },
    digest = createHash('sha256')
      .update(
        JSON.stringify([r, verified.certificate.artifactDigest, terms, sys.projectedSolution]),
      )
      .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.independentPlanReplay,
      c.projectedTarget,
      c.terms,
      c.blockEncodingCircuitConstructed,
      c.actualQueriesMeasured,
      c.hardwareExecuted,
    ]) !== JSON.stringify([digest, verified, sys.projectedSolution, terms, false, false, false])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-projected-linear-planning-artifact' as const,
    certificate: {
      artifactDigest: digest,
      projectedTarget: sys.projectedSolution,
      hardwareExecuted: false as const,
    },
  };
}
