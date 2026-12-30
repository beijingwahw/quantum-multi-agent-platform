import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyComplexDephasingSdp,
  type ComplexDephasingSdpCertificateRequest,
} from './complex-dephasing-sdp-certificate.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
export type ComplexDephasingComplementaryDualRequest = Omit<
  ComplexDephasingSdpCertificateRequest,
  'dualDiagonal'
>;
/**
 * For a correlation SDP, optimal primal X obeys (Diag(y)-B)X=0.
 * Because diag X=1, y_i=(BX)_ii is forced. Derive the exact rational
 * diagonal, reject imaginary or negative entries, check the entire
 * complementary product, then independently verify primal/dual PSD.
 * Failure to close is not an infeasibility or suboptimality assertion.
 */
export function certifyComplexDephasingComplementaryDual(
  input: ComplexDephasingComplementaryDualRequest,
) {
  const r = structuredClone(input),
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
    throw new RangeError('Invalid bounded complementary dephasing dual');
  const scope = 'exact-complex-dephasing-complementary-slackness-dual' as const,
    A = boundedComplexRational(b);
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      X = r.primalCorrelation.map((row) => row.map(A.pc)),
      BX = B.map((row) =>
        Array.from({ length: d }, (_, j) =>
          row.reduce((sum, v, k) => A.cadd(sum, A.cmul(v, X[k]![j]!)), A.zero),
        ),
      ),
      diag = BX.map((row, i) => row[i]!);
    if (diag.some((x) => x.im.n !== 0n || x.re.n < 0n))
      return { status: 'complementary-dual-diagonal-withheld' as const, scope, certificate: null };
    const y = diag.map((x) => x.re);
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++) {
        const product = A.cadd(BX[i]![j]!, A.cscale(X[i]![j]!, -y[i]!.n, y[i]!.d));
        if (product.re.n !== 0n || product.im.n !== 0n)
          return {
            status: 'complementary-dual-product-nonzero' as const,
            scope,
            certificate: null,
          };
      }
    const req = { ...r, dualDiagonal: y.map(serializeSignedRational) },
      proof = certifyComplexDephasingSdp(req),
      replay = verifyComplexDephasingSdp(req, proof);
    if (!replay.certificate?.exactOptimum)
      return {
        status: 'complementary-dual-PSD-admission-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: 'certified-exact-complementary-complex-dephasing-dual' as const,
      scope,
      certificate: {
        dualDiagonal: req.dualDiagonal,
        sdpProof: proof,
        independentSdpReplay: replay,
        exactOptimum: replay.certificate.exactOptimum,
        unrestrictedCellRecoveryOptimalityEstablished: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'complementary-dual-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
