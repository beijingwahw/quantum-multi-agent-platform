import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyFiniteBpxDirectConditionComparison } from '../../research/finite-bpx-direct-condition-comparison-replay.js';
import { verifyFiniteBpxCommutingGradient } from '../../research/finite-bpx-commuting-gradient-replay.js';
import { verifyFiniteBpxMinimumNormSolution } from '../../research/finite-bpx-minimum-norm-solution-replay.js';
import { bpxOracleResourceLedger } from '../../research/bpx-oracle-resource.js';
import type {
  BpxFinitePlanningArtifactRequest,
  compileBpxFinitePlanningArtifact,
} from './bpx-finite-planning-artifact.js';
export type BpxFinitePlanningArtifactReport = ReturnType<typeof compileBpxFinitePlanningArtifact>;
/** Replay all independent finite BPX mathematical proofs and bind the
 * published abstract oracle ledger and normalized spectral gap proxies.
 * Never promote source-level counts to compiled physical execution. */
export function verifyBpxFinitePlanningArtifact(
  input: BpxFinitePlanningArtifactRequest,
  claimed: BpxFinitePlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    s = r.spectrum,
    b = s.maxIntegerBits,
    A = boundedComplexRational(b);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    cv = verifyFiniteBpxDirectConditionComparison(s, c.conditionProof);
  if (!cv.certificate) return mismatch('finite condition proof withheld');
  const search = c.conditionProof.certificate.spectralSearchProof.certificate;
  if (Object.is(search, null)) return mismatch('finite search proof withheld');
  const gv = verifyFiniteBpxCommutingGradient(
      {
        spatialDimension: s.spatialDimension,
        finestLevel: s.finestLevel,
        maxFineEdges: r.maxFineEdges,
        maxEntryChecks: r.maxGradientEntryChecks,
        maxIntegerBits: b,
      },
      c.gradientProof,
    ),
    uv = verifyFiniteBpxMinimumNormSolution(
      {
        spectralRequest: search.finalRequest,
        spectralProof: search.finalProof,
        rhs: r.dimensionlessRhs,
      },
      c.solutionProof,
    );
  if (!gv.certificate || !uv.certificate || s.finestLevel < 2)
    return mismatch('gradient, solution or oracle domain withheld');
  const ledger = bpxOracleResourceLedger(s.spatialDimension, s.finestLevel);
  if (ledger.gradientNormalizationSquared !== gv.certificate.normalizationSquaredUpper.toString())
    return mismatch('oracle and spectral normalization differ');
  try {
    const l = A.pc({
        realNumerator: search.lambdaLower.numerator,
        imaginaryNumerator: 0,
        denominator: search.lambdaLower.denominator,
      }).re,
      gap = A.scale(l, 1n, BigInt(gv.certificate.normalizationSquaredUpper)),
      inverse = A.f(gap.d, gap.n),
      proxies = {
        gradientInverseNormalizedSingularMinimumSquaredUpper: serializeSignedRational(inverse),
        gramInverseNormalizedEigenMinimumUpper: serializeSignedRational(inverse),
        gramInverseNormalizedEigenMinimumSquaredUpper: serializeSignedRational(
          A.mul(inverse, inverse),
        ),
      },
      digest = createHash('sha256')
        .update(
          JSON.stringify([r, cv.certificate, gv.certificate, uv.certificate, ledger, proxies]),
        )
        .digest('hex');
    if (
      JSON.stringify([
        c.artifactDigest,
        c.independentConditionReplay,
        c.independentGradientReplay,
        c.independentSolutionReplay,
        c.publishedAbstractOracleLedger,
        c.normalizedGapProxies,
        c.qsvtPhaseSequenceConstructed,
        c.actualQueriesMeasured,
        c.hardwareExecuted,
      ]) !== JSON.stringify([digest, cv, gv, uv, ledger, proxies, false, false, false])
    )
      return mismatch('finite planning evidence, resource accounting, or scope differs');
    return {
      status: 'verified-finite-BPX-planning-artifact' as const,
      certificate: {
        artifactDigest: digest,
        normalizedGapProxies: proxies,
        actualQueriesMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'BPX-core-planning-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
