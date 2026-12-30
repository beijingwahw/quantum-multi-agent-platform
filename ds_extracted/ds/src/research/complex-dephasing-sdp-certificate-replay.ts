import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import type {
  certifyComplexDephasingSdp,
  ComplexDephasingSdpCertificateRequest,
} from './complex-dephasing-sdp-certificate.js';
export type ComplexDephasingSdpCertificateReport = ReturnType<typeof certifyComplexDephasingSdp>;
/** Independently replay all three PSD witnesses and exact primal-dual
 * objective using the upper-triangle Hermitian inner-product identity.
 * Tight bounds prove the unrestricted finite correlation SDP optimum. */
export function verifyComplexDephasingSdp(
  input: ComplexDephasingSdpCertificateRequest,
  claimed: ComplexDephasingSdpCertificateReport,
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
    r.primalCorrelation.some((row) => row.length !== d) ||
    r.dualDiagonal.length !== d
  )
    throw new RangeError('Invalid dephasing SDP replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (v: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: v.numerator, imaginaryNumerator: '0', denominator: v.denominator }).re;
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      X = r.primalCorrelation.map((row) => row.map(A.pc)),
      y = r.dualDiagonal.map(f),
      q = B[0]![0]!,
      eq = (x: typeof q, z: typeof q) =>
        x.re.n === z.re.n && x.re.d === z.re.d && x.im.n === z.im.n && x.im.d === z.im.d;
    if (
      q.im.n !== 0n ||
      q.re.n < 0n ||
      q.re.n > q.re.d ||
      B.some((row, i) => !eq(row[i]!, q)) ||
      X.some((row, i) => !eq(row[i]!, A.one))
    )
      return mismatch('weighted or primal diagonal invalid');
    const slack = B.map((row, i) =>
        row.map((v, j) =>
          A.cadd(A.cscale(v, -1n), i === j ? A.cscale(A.one, y[i]!.n, y[i]!.d) : A.zero),
        ),
      ),
      reqs = [
        { matrix: r.weightedCorrelation, maxIntegerBits: b },
        { matrix: r.primalCorrelation, maxIntegerBits: b },
        { matrix: slack.map((row) => row.map(A.serialize)), maxIntegerBits: b },
      ];
    if (c.psdProofs.length !== 3) return mismatch('PSD proof count mismatch');
    const replays = reqs.map((req, i) => verifyExactHermitianPsdFactor(req, c.psdProofs[i]!));
    if (replays.some((x) => !x.certificate))
      return { status: 'dephasing-SDP-PSD-replay-withheld' as const, certificate: null };
    let value = A.f(0n);
    for (let i = 0; i < d; i++) {
      value = A.add(value, B[i]![i]!.re);
      for (let j = i + 1; j < d; j++)
        value = A.add(value, A.scale(A.cmul(B[i]![j]!, A.conj(X[i]![j]!)).re, 2n));
    }
    const lower = A.scale(value, 1n, BigInt(d * d)),
      upper = A.scale(
        y.reduce((s, x) => A.add(s, x), A.f(0n)),
        1n,
        BigInt(d * d),
      ),
      gap = A.sub(upper, lower),
      exact = gap.n === 0n,
      digest = createHash('sha256')
        .update(
          JSON.stringify([
            r,
            c.psdProofs,
            serializeSignedRational(lower),
            serializeSignedRational(upper),
          ]),
        )
        .digest('hex');
    if (
      gap.n < 0n ||
      JSON.stringify([
        c.modelDigest,
        c.logicalDimension,
        c.cellWeight,
        c.primalFidelity,
        c.dualFidelityUpperBound,
        c.optimalityGap,
        c.exactOptimum,
        c.primalRank,
        c.independentPsdReplays,
        c.unrestrictedCellRecoveryOptimalityEstablished,
        c.hardwareRecoveryExecuted,
      ]) !==
        JSON.stringify([
          digest,
          d,
          serializeSignedRational(q.re),
          serializeSignedRational(lower),
          serializeSignedRational(upper),
          serializeSignedRational(gap),
          exact ? serializeSignedRational(lower) : null,
          replays[1]!.certificate!.rank,
          replays,
          exact,
          false,
        ])
    )
      return mismatch('complex SDP objective or optimality scope differs');
    return {
      status: 'verified-complex-dephasing-SDP-certificate' as const,
      certificate: {
        modelDigest: digest,
        primalFidelity: serializeSignedRational(lower),
        dualFidelityUpperBound: serializeSignedRational(upper),
        exactOptimum: exact ? serializeSignedRational(lower) : null,
        unrestrictedCellRecoveryOptimalityEstablished: exact,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-SDP-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
