import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
import type {
  ComplexDephasingComplementaryDualRequest,
  certifyComplexDephasingComplementaryDual,
} from './complex-dephasing-complementary-dual.js';
export type ComplexDephasingComplementaryDualReport = ReturnType<
  typeof certifyComplexDephasingComplementaryDual
>;
/** Replay the forced diagonal using the Hermitian row inner product,
 * then independently validate the SDP and zero gap. PSD + zero gap
 * implies complementary slackness, so no producer product is trusted. */
export function verifyComplexDephasingComplementaryDual(
  input: ComplexDephasingComplementaryDualRequest,
  claimed: ComplexDephasingComplementaryDualReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.weightedCorrelation.length,
    b = r.maxIntegerBits;
  if (
    !Number.isSafeInteger(d) ||
    d < 2 ||
    d > 16 ||
    (d & (d - 1)) !== 0 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096 ||
    r.weightedCorrelation.some((row) => row.length !== d) ||
    r.primalCorrelation.length !== d ||
    r.primalCorrelation.some((row) => row.length !== d)
  )
    throw new RangeError('Invalid bounded complementary dephasing dual replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      X = r.primalCorrelation.map((row) => row.map(A.pc));
    const diagonals = B.map((row, i) => A.dot(X[i]!, row));
    if (diagonals.some((x) => x.im.n !== 0n || x.re.n < 0n))
      return mismatch('forced dual diagonal is not nonnegative real');
    const y = diagonals.map((x) => serializeSignedRational(x.re));
    if (JSON.stringify(c.dualDiagonal) !== JSON.stringify(y))
      return mismatch('forced non-dyadic dual differs');
    const v = verifyComplexDephasingSdp({ ...r, dualDiagonal: y }, c.sdpProof);
    if (
      !v.certificate?.exactOptimum ||
      JSON.stringify(v) !== JSON.stringify(c.independentSdpReplay) ||
      JSON.stringify(v.certificate.exactOptimum) !== JSON.stringify(c.exactOptimum) ||
      !Object.is(c.unrestrictedCellRecoveryOptimalityEstablished, true)
    )
      return mismatch('independent PSD or exact optimum differs');
    return {
      status: 'verified-exact-complementary-complex-dephasing-dual' as const,
      certificate: {
        dualDiagonal: y,
        exactOptimum: v.certificate.exactOptimum,
        unrestrictedCellRecoveryOptimalityEstablished: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'complementary-dual-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
