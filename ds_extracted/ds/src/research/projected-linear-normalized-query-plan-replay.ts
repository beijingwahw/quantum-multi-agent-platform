import { createHash } from 'node:crypto';
import { verifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound-replay.js';
import { verifyProjectedLinearQueryProxy } from './projected-linear-query-proxy-replay.js';
import type { ProjectedLinearQueryProxyRequest } from './projected-linear-query-proxy.js';
import type { certifyProjectedLinearNormalizedQueryPlan } from './projected-linear-normalized-query-plan.js';
export type ProjectedLinearNormalizedQueryPlanReport = ReturnType<
  typeof certifyProjectedLinearNormalizedQueryPlan
>;
/** Independently bind the finite spectral norm witness and exact dyadic
 * query-term proof to their common declaration and nonexecution scope. */
export function verifyProjectedLinearNormalizedQueryPlan(
  input: ProjectedLinearQueryProxyRequest,
  claimed: ProjectedLinearNormalizedQueryPlanReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    norm = verifyExactBlockEncodingNormBound(
      {
        matrix: r.system.matrix,
        normalization: r.blockEncodingNormalization,
        maxIntegerBits: r.system.maxIntegerBits,
      },
      c.normProof,
    ),
    proxy = verifyProjectedLinearQueryProxy(r, c.queryTermProxy);
  if (!norm.certificate || !proxy.certificate)
    return { status: 'normalized-query-plan-proof-replay-withheld' as const, certificate: null };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, norm.certificate.modelDigest, proxy.certificate.modelDigest]))
    .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.independentNormReplay,
      c.independentProxyReplay,
      c.spectralNormAtMostDeclaredNormalization,
      c.blockEncodingCircuitConstructed,
      c.actualQueriesMeasured,
    ]) !== JSON.stringify([digest, norm, proxy, true, false, false])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-projected-linear-normalized-query-plan' as const,
    certificate: {
      artifactDigest: digest,
      spectralNormAtMostDeclaredNormalization: true as const,
      blockEncodingCircuitConstructed: false as const,
      actualQueriesMeasured: false as const,
    },
  };
}
