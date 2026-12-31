import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyProjectedOdeHistorySystem,
  type ProjectedOdeHistorySystemRequest,
} from './projected-ode-history-system.js';
import { certifyProjectedLinearResidualCorrection } from './projected-linear-residual-correction.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
/** Finite boundary-only version of the normalized-RHS initial scaling in
 * arXiv:2612.45795 Eqs. (45), (58). Divide the first equation by s, keep
 * RHS unchanged; the inverse terminal first column is multiplied by s.
 * Unlike multiplying RHS, this changes the normalized-input sensitivity. */
export function certifyProjectedOdeInitialRowScaling(
  input: Omit<ProjectedOdeHistorySystemRequest, 'initialScale'>,
  initialRowScale: Fraction,
) {
  const r = structuredClone(input),
    scale = structuredClone(initialRowScale),
    A = boundedComplexRational(r.maxIntegerBits),
    s = A.pc({
      realNumerator: scale.numerator,
      imaginaryNumerator: '0',
      denominator: scale.denominator,
    }).re;
  if (s.n <= 0n) throw new RangeError('Initial row scale must be positive');
  const scope = 'finite-boundary-history-initial-row-scaling-normalized-RHS-sensitivity' as const,
    ordinary = certifyProjectedOdeHistorySystem({
      ...r,
      initialScale: { numerator: '1', denominator: '1' },
    });
  if (!ordinary.certificate)
    return { status: 'scaled-history-ordinary-proof-withheld' as const, scope, certificate: null };
  const o = ordinary.certificate,
    d = r.initial.length;
  try {
    const matrix = o.projectedRequest.matrix.map((row, i) =>
        row.map((x) => (i < d ? A.serialize(A.cscale(A.pc(x), s.d, s.n)) : x)),
      ),
      req = { ...o.projectedRequest, matrix },
      scaled = certifyProjectedLinearResidualCorrection(req);
    if (!scaled.certificate)
      return {
        status: 'scaled-history-projected-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const p = scaled.certificate,
      z = o.projectedProof.certificate;
    if (Object.is(z, null))
      return {
        status: 'scaled-history-ordinary-projected-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const frac = (x: Fraction) =>
        A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator })
          .re,
      norm0 = A.normV(z.projectedSolution.map(A.pc)),
      norm1 = A.normV(p.projectedSolution.map(A.pc)),
      rhsNorm = A.normV(req.rhs.map(A.pc)),
      ratio = (f: Fraction, n: typeof norm0) => {
        const v = A.mul(frac(f), rhsNorm);
        return A.f(v.n * n.d, v.d * n.n);
      },
      rho0 = ratio(z.projectedInverseFrobeniusNormSquared, norm0),
      rho1 = ratio(p.projectedInverseFrobeniusNormSquared, norm1),
      expected = o.history.flat().map((x) => A.serialize(A.cscale(A.pc(x), s.n, s.d)));
    if (JSON.stringify(p.originalSolution) !== JSON.stringify(expected))
      throw new Error('Initial equation scaling solution mismatch');
    return {
      status: 'certified-projected-ODE-initial-row-scaling' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, scale, o.modelDigest, p.modelDigest]))
          .digest('hex'),
        ordinaryHistory: ordinary,
        scaledRequest: req,
        scaledProof: scaled,
        ordinarySensitivitySquaredUpper: serializeSignedRational(rho0),
        scaledSensitivitySquaredUpper: serializeSignedRational(rho1),
        initialRowScale: serializeSignedRational(s),
        rhsUnchanged: true as const,
        rhsUnitNorm: rhsNorm.n === rhsNorm.d,
        quantumOracleComplexityMeasured: false as const,
        discretizationErrorCertified: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'scaled-history-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
