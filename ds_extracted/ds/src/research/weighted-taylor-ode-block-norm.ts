import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  certifyWeightedTaylorOdeBlockSystem,
  type WeightedTaylorOdeBlockSystemRequest,
} from './weighted-taylor-ode-block-system.js';
import { verifyWeightedTaylorOdeBlockSystem } from './weighted-taylor-ode-block-system-replay.js';
import { certifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound.js';
import { verifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound-replay.js';
/** Verify the finite sparse matrix from Eq. (46) actually has operator
 * norm at most one using a bounded exact PSD factorization, in addition
 * to independent weighted Taylor recurrence proof. No oracle circuit. */
export function certifyWeightedTaylorOdeBlockNorm(input: WeightedTaylorOdeBlockSystemRequest) {
  const r = structuredClone(input),
    scope = 'verified-weighted-Taylor-block-system-with-finite-spectral-normalization' as const,
    system = certifyWeightedTaylorOdeBlockSystem(r),
    replay = verifyWeightedTaylorOdeBlockSystem(r, system);
  if (!system.certificate || !replay.certificate)
    return {
      status: 'weighted-Taylor-block-system-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = system.certificate,
    N = c.scalarSystemDimension,
    n = r.initial.length,
    A = boundedComplexRational(r.maxIntegerBits);
  if (N > 128)
    return {
      status: 'weighted-Taylor-dense-norm-dimension-withheld' as const,
      scope,
      certificate: null,
    };
  const matrix = Array.from({ length: N }, () => Array(N).fill(A.zero) as Array<typeof A.zero>);
  for (const [bi, row] of c.normalizedSparseBlocks.entries())
    for (const entry of row)
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          matrix[bi * n + i]![entry.column * n + j] = A.cadd(
            matrix[bi * n + i]![entry.column * n + j]!,
            A.pc(entry.matrix[i]![j]!),
          );
  const req = {
      matrix: matrix.map((row) => row.map(A.serialize)),
      normalization: { numerator: '1', denominator: '1' },
      maxIntegerBits: r.maxIntegerBits,
    },
    norm = certifyExactBlockEncodingNormBound(req),
    normReplay = verifyExactBlockEncodingNormBound(req, norm);
  if (!normReplay.certificate)
    return {
      status: 'weighted-Taylor-spectral-norm-proof-withheld' as const,
      scope,
      certificate: null,
    };
  return {
    status: 'certified-weighted-Taylor-block-normalization' as const,
    scope,
    certificate: {
      systemProof: system,
      independentSystemReplay: replay,
      normRequest: req,
      normProof: norm,
      independentNormReplay: normReplay,
      systemDimension: N,
      spectralNormAtMostOneCertified: true as const,
      truncationBoundSatisfied: c.truncationBoundSatisfied,
      blockEncodingCircuitConstructed: false as const,
      quantumOracleComplexityMeasured: false as const,
    },
  };
}
