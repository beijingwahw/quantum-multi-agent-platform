import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyProjectedOdeHistorySystem } from './projected-ode-history-system-replay.js';
import { verifyProjectedLinearResidualCorrection } from './projected-linear-residual-correction-replay.js';
import type { certifyProjectedOdeInitialRowScaling } from './projected-ode-initial-row-scaling.js';
import type { ProjectedOdeHistorySystemRequest } from './projected-ode-history-system.js';
export type ProjectedOdeInitialRowScalingReport = ReturnType<
  typeof certifyProjectedOdeInitialRowScaling
>;
/** Reconstruct first-row scaling of the normalized-input history system,
 * independently replay both inverse/terminal proofs, and compare exact
 * projected inverse Frobenius/target norm sensitivity ratios. */
export function verifyProjectedOdeInitialRowScaling(
  input: Omit<ProjectedOdeHistorySystemRequest, 'initialScale'>,
  initialRowScale: { numerator: string; denominator: string },
  claimed: ProjectedOdeInitialRowScalingReport,
) {
  const r = structuredClone(input),
    scale = structuredClone(initialRowScale),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    ordinary = verifyProjectedOdeHistorySystem(
      { ...r, initialScale: { numerator: '1', denominator: '1' } },
      c.ordinaryHistory,
    );
  if (!ordinary.certificate || Object.is(c.ordinaryHistory.certificate, null))
    return { status: 'scaled-history-ordinary-replay-withheld' as const, certificate: null };
  const o = c.ordinaryHistory.certificate,
    frac = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    s = frac(scale);
  if (s.n <= 0n) throw new RangeError('Invalid row scale');
  const matrix = o.projectedRequest.matrix.map((row, i) =>
      row.map((x) => (i < r.initial.length ? A.serialize(A.cscale(A.pc(x), s.d, s.n)) : x)),
    ),
    req = { ...o.projectedRequest, matrix };
  if (JSON.stringify(c.scaledRequest) !== JSON.stringify(req))
    return mismatch('initial-row matrix or RHS differs');
  const scaled = verifyProjectedLinearResidualCorrection(req, c.scaledProof);
  if (
    !scaled.certificate ||
    Object.is(c.scaledProof.certificate, null) ||
    Object.is(o.projectedProof.certificate, null)
  )
    return { status: 'scaled-history-residual-replay-withheld' as const, certificate: null };
  const z = o.projectedProof.certificate,
    y = c.scaledProof.certificate,
    rhs = A.normV(req.rhs.map(A.pc)),
    sensitivity = (proof: typeof z) => {
      const t = A.mul(frac(proof.projectedInverseFrobeniusNormSquared), rhs),
        n = A.normV(proof.projectedSolution.map(A.pc));
      return A.f(t.n * n.d, t.d * n.n);
    },
    ordinaryRatio = sensitivity(z),
    scaledRatio = sensitivity(y),
    expected = o.history.flat().map((x) => A.serialize(A.cscale(A.pc(x), s.n, s.d))),
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          scale,
          ordinary.certificate.modelDigest,
          scaled.certificate.modelDigest,
        ]),
      )
      .digest('hex');
  if (
    JSON.stringify(y.originalSolution) !== JSON.stringify(expected) ||
    JSON.stringify([
      c.modelDigest,
      c.ordinarySensitivitySquaredUpper,
      c.scaledSensitivitySquaredUpper,
      c.initialRowScale,
      c.rhsUnchanged,
      c.rhsUnitNorm,
      c.quantumOracleComplexityMeasured,
      c.discretizationErrorCertified,
    ]) !==
      JSON.stringify([
        digest,
        serializeSignedRational(ordinaryRatio),
        serializeSignedRational(scaledRatio),
        serializeSignedRational(s),
        true,
        rhs.n === rhs.d,
        false,
        false,
      ])
  )
    return mismatch('initial scaling sensitivity or exact solution differs');
  return {
    status: 'verified-projected-ODE-initial-row-scaling' as const,
    certificate: {
      modelDigest: digest,
      ordinarySensitivitySquaredUpper: serializeSignedRational(ordinaryRatio),
      scaledSensitivitySquaredUpper: serializeSignedRational(scaledRatio),
      quantumOracleComplexityMeasured: false as const,
    },
  };
}
