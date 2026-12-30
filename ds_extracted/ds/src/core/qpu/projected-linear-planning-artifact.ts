import { createHash } from 'node:crypto';
import { certifyProjectedLinearNormalizedQueryPlan } from '../../research/projected-linear-normalized-query-plan.js';
import { verifyProjectedLinearNormalizedQueryPlan } from '../../research/projected-linear-normalized-query-plan-replay.js';
import type { ProjectedLinearQueryProxyRequest } from '../../research/projected-linear-query-proxy.js';
/** Core planning admission for the finite projected-linear algorithm
 * evidence. Require verified matrix spectral normalization, exact
 * projected residual proof and dyadic norm-term comparison before
 * returning a planning artifact, with no oracle or hardware call. */
export function compileProjectedLinearPlanningArtifact(input: ProjectedLinearQueryProxyRequest) {
  const r = structuredClone(input),
    scope = 'verified-projected-linear-core-planning-artifact-no-quantum-execution' as const,
    plan = certifyProjectedLinearNormalizedQueryPlan(r),
    replay = verifyProjectedLinearNormalizedQueryPlan(r, plan);
  if (!plan.certificate || !replay.certificate)
    return { status: 'projected-linear-core-plan-withheld' as const, scope, certificate: null };
  const proxy = plan.certificate.queryTermProxy.certificate;
  if (!proxy?.systemProof.certificate)
    return {
      status: 'projected-linear-core-system-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const sys = proxy.systemProof.certificate,
    terms = {
      originalProjectionProbability: sys.originalProjectionProbability,
      amplifiedProjectionProbability: sys.amplifiedProjectionProbability,
      additiveMatrixTermUpper: proxy.additiveMatrixTermUpper,
      initialStateTermUpper: proxy.initialStateTermUpper,
      directMultiplicityTermUpper: proxy.directMultiplicityTermUpper,
    },
    digest = createHash('sha256')
      .update(JSON.stringify([r, replay.certificate.artifactDigest, terms, sys.projectedSolution]))
      .digest('hex');
  return {
    status: 'compiled-verified-projected-linear-planning-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      normalizedPlanProof: plan,
      independentPlanReplay: replay,
      projectedTarget: sys.projectedSolution,
      terms,
      blockEncodingCircuitConstructed: false as const,
      actualQueriesMeasured: false as const,
      hardwareExecuted: false as const,
    },
  };
}
