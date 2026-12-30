import { createHash } from 'node:crypto';
import {
  certifyProjectedLinearQueryProxy,
  type ProjectedLinearQueryProxyRequest,
} from './projected-linear-query-proxy.js';
import { verifyProjectedLinearQueryProxy } from './projected-linear-query-proxy-replay.js';
import { certifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound.js';
import { verifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound-replay.js';
/** Gate finite projected-linear query term proxies with an independently
 * proved actual spectral normalization of the declared matrix. This is
 * a planning artifact, not a constructed block-encoding or query count. */
export function certifyProjectedLinearNormalizedQueryPlan(input: ProjectedLinearQueryProxyRequest) {
  const r = structuredClone(input),
    scope = 'finite-projected-linear-query-planning-with-verified-spectral-normalization' as const,
    normRequest = {
      matrix: r.system.matrix,
      normalization: r.blockEncodingNormalization,
      maxIntegerBits: r.system.maxIntegerBits,
    },
    norm = certifyExactBlockEncodingNormBound(normRequest),
    normReplay = verifyExactBlockEncodingNormBound(normRequest, norm);
  if (!normReplay.certificate)
    return {
      status: 'projected-linear-normalization-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const proxy = certifyProjectedLinearQueryProxy(r),
    proxyReplay = verifyProjectedLinearQueryProxy(r, proxy);
  if (!proxyReplay.certificate)
    return {
      status: 'projected-linear-query-term-proof-withheld' as const,
      scope,
      certificate: null,
    };
  return {
    status: 'certified-projected-linear-normalized-query-plan' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(
          JSON.stringify([
            r,
            normReplay.certificate.modelDigest,
            proxyReplay.certificate.modelDigest,
          ]),
        )
        .digest('hex'),
      normProof: norm,
      independentNormReplay: normReplay,
      queryTermProxy: proxy,
      independentProxyReplay: proxyReplay,
      spectralNormAtMostDeclaredNormalization: true as const,
      blockEncodingCircuitConstructed: false as const,
      actualQueriesMeasured: false as const,
    },
  };
}
