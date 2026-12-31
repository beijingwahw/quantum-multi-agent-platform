import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from '../../research/bounded-complex-rational.js';
import { certifyFiniteBpxDirectConditionComparison } from '../../research/finite-bpx-direct-condition-comparison.js';
import { verifyFiniteBpxDirectConditionComparison } from '../../research/finite-bpx-direct-condition-comparison-replay.js';
import {
  certifyFiniteBpxCommutingGradient,
  type FiniteBpxCommutingGradientRequest,
} from '../../research/finite-bpx-commuting-gradient.js';
import { verifyFiniteBpxCommutingGradient } from '../../research/finite-bpx-commuting-gradient-replay.js';
import { certifyFiniteBpxMinimumNormSolution } from '../../research/finite-bpx-minimum-norm-solution.js';
import { verifyFiniteBpxMinimumNormSolution } from '../../research/finite-bpx-minimum-norm-solution-replay.js';
import type { FiniteBpxDyadicSpectralSearchRequest } from '../../research/finite-bpx-dyadic-spectral-search.js';
import { bpxOracleResourceLedger } from '../../research/bpx-oracle-resource.js';
export interface BpxFinitePlanningArtifactRequest {
  readonly spectrum: FiniteBpxDyadicSpectralSearchRequest;
  readonly maxFineEdges: number;
  readonly maxGradientEntryChecks: number;
  readonly dimensionlessRhs: readonly GaussianRationalInput[];
}
/** Compose exact finite BPX condition, gradient normalization and
 * minimum-norm coefficient reference into a core planning artifact.
 * Attach published abstract oracle gate counts and exact normalized
 * spectral-gap proxies; no actual QSVT phase or circuit synthesis. */
export function compileBpxFinitePlanningArtifact(input: BpxFinitePlanningArtifactRequest) {
  const r = structuredClone(input),
    s = r.spectrum,
    b = s.maxIntegerBits,
    A = boundedComplexRational(b),
    scope = 'finite-BPX-mathematical-oracle-planning-artifact-no-execution' as const,
    condition = certifyFiniteBpxDirectConditionComparison(s),
    cv = verifyFiniteBpxDirectConditionComparison(s, condition);
  if (
    !cv.certificate ||
    !condition.certificate ||
    Object.is(condition.certificate.spectralSearchProof.certificate, null)
  )
    return { status: 'BPX-core-spectral-evidence-withheld' as const, scope, certificate: null };
  const search = condition.certificate.spectralSearchProof.certificate,
    gr: FiniteBpxCommutingGradientRequest = {
      spatialDimension: s.spatialDimension,
      finestLevel: s.finestLevel,
      maxFineEdges: r.maxFineEdges,
      maxEntryChecks: r.maxGradientEntryChecks,
      maxIntegerBits: b,
    },
    gradient = certifyFiniteBpxCommutingGradient(gr),
    gv = verifyFiniteBpxCommutingGradient(gr, gradient),
    sr = {
      spectralRequest: search.finalRequest,
      spectralProof: search.finalProof,
      rhs: r.dimensionlessRhs,
    },
    solution = certifyFiniteBpxMinimumNormSolution(sr),
    uv = verifyFiniteBpxMinimumNormSolution(sr, solution);
  if (!gv.certificate || !uv.certificate)
    return {
      status: 'BPX-core-gradient-or-solution-evidence-withheld' as const,
      scope,
      certificate: null,
    };
  if (s.finestLevel < 2)
    return {
      status: 'BPX-core-published-oracle-ledger-domain-withheld' as const,
      scope,
      certificate: null,
    };
  const ledger = bpxOracleResourceLedger(s.spatialDimension, s.finestLevel);
  if (ledger.gradientNormalizationSquared !== gv.certificate.normalizationSquaredUpper.toString())
    throw new Error('BPX normalization evidence/ledger invariant');
  try {
    const lower = A.pc({
        realNumerator: search.lambdaLower.numerator,
        imaginaryNumerator: 0,
        denominator: search.lambdaLower.denominator,
      }).re,
      reciprocal = A.f(BigInt(gv.certificate.normalizationSquaredUpper) * lower.d, lower.n),
      proxies = {
        gradientInverseNormalizedSingularMinimumSquaredUpper: serializeSignedRational(reciprocal),
        gramInverseNormalizedEigenMinimumUpper: serializeSignedRational(reciprocal),
        gramInverseNormalizedEigenMinimumSquaredUpper: serializeSignedRational(
          A.mul(reciprocal, reciprocal),
        ),
      },
      digest = createHash('sha256')
        .update(
          JSON.stringify([r, cv.certificate, gv.certificate, uv.certificate, ledger, proxies]),
        )
        .digest('hex');
    return {
      status: 'compiled-verified-finite-BPX-planning-artifact' as const,
      scope,
      certificate: {
        artifactDigest: digest,
        conditionProof: condition,
        independentConditionReplay: cv,
        gradientProof: gradient,
        independentGradientReplay: gv,
        solutionProof: solution,
        independentSolutionReplay: uv,
        publishedAbstractOracleLedger: ledger,
        normalizedGapProxies: proxies,
        qsvtPhaseSequenceConstructed: false as const,
        actualQueriesMeasured: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-core-planning-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
