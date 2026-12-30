import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import {
  certifyTimeDependentVolterraOdeBlockSystem,
  type TimeDependentVolterraOdeBlockSystemRequest,
} from './time-dependent-volterra-ode-block-system.js';
import { verifyTimeDependentVolterraOdeBlockSystem } from './time-dependent-volterra-ode-block-system-replay.js';
import { certifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound.js';
import { verifyExactBlockEncodingNormBound } from './exact-block-encoding-norm-bound-replay.js';
/** Exact finite spectral normalization check for the sparse normalized
 * Volterra matrix of Eq. (58). The independently replayed PSD factor proves
 * this concrete B is a contraction, not a physical oracle implementation. */
export function certifyTimeDependentVolterraOdeBlockNorm(
  input: TimeDependentVolterraOdeBlockSystemRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-Volterra-block-system-spectral-normalization' as const,
    system = certifyTimeDependentVolterraOdeBlockSystem(r),
    replay = verifyTimeDependentVolterraOdeBlockSystem(r, system);
  if (!system.certificate || !replay.certificate)
    return { status: 'Volterra-block-system-proof-withheld' as const, scope, certificate: null };
  const c = system.certificate,
    N = c.scalarSystemDimension,
    n = r.initial.length,
    A = boundedComplexRational(r.maxIntegerBits);
  if (N > 128)
    return { status: 'Volterra-dense-norm-dimension-withheld' as const, scope, certificate: null };
  const matrix = Array.from({ length: N }, () => Array<GaussianRational>(N).fill(A.zero));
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
    return { status: 'Volterra-spectral-norm-proof-withheld' as const, scope, certificate: null };
  return {
    status: 'certified-Volterra-block-normalization' as const,
    scope,
    certificate: {
      systemProof: system,
      independentSystemReplay: replay,
      normRequest: req,
      normProof: norm,
      independentNormReplay: normReplay,
      scalarSystemDimension: N,
      spectralNormAtMostOneCertified: true as const,
      blockEncodingCircuitConstructed: false as const,
      quantumOracleComplexityMeasured: false as const,
    },
  };
}
