import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ComplexDephasingSdpCertificateRequest {
  readonly weightedCorrelation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly primalCorrelation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly dualDiagonal: readonly Fraction[];
  readonly maxIntegerBits: number;
}
/** Exact primal-dual certificate for the complex dephasing-cell recovery
 * SDP of arXiv:2612.45816. X>=0, diag(X)=1 is a feasible recovery Gram
 * matrix, and diag(y)-B>=0 yields the dual bound. Tight rational witnesses
 * certify unrestricted cell optimality without a numerical SDP claim. */
export function certifyComplexDephasingSdp(input: ComplexDephasingSdpCertificateRequest) {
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
    r.primalCorrelation.some((row) => row.length !== d) ||
    r.dualDiagonal.length !== d
  )
    throw new RangeError('Invalid finite complex dephasing SDP certificate');
  const A = boundedComplexRational(b),
    scope = 'exact-complex-dephasing-recovery-cell-primal-dual-certificate' as const,
    f = (v: Fraction) =>
      A.pc({ realNumerator: v.numerator, imaginaryNumerator: '0', denominator: v.denominator }).re,
    eq = (x: ReturnType<typeof A.pc>, y: ReturnType<typeof A.pc>) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    sub = (x: ReturnType<typeof A.pc>, y: ReturnType<typeof A.pc>) => A.cadd(x, A.cscale(y, -1n));
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      X = r.primalCorrelation.map((row) => row.map(A.pc)),
      y = r.dualDiagonal.map(f),
      q = B[0]![0]!;
    if (
      q.im.n !== 0n ||
      q.re.n < 0n ||
      q.re.n > q.re.d ||
      B.some((row, i) => !eq(row[i]!, q)) ||
      X.some((row, i) => !eq(row[i]!, A.one))
    )
      return {
        status: 'dephasing-SDP-invalid-weight-or-primal-diagonal' as const,
        scope,
        certificate: null,
      };
    const slack = B.map((row, i) =>
        row.map((v, j) => sub(i === j ? A.cscale(A.one, y[i]!.n, y[i]!.d) : A.zero, v)),
      ),
      reqs = [
        { matrix: r.weightedCorrelation, maxIntegerBits: b },
        { matrix: r.primalCorrelation, maxIntegerBits: b },
        { matrix: slack.map((row) => row.map(A.serialize)), maxIntegerBits: b },
      ],
      proofs = reqs.map(certifyExactHermitianPsdFactor),
      replays = reqs.map((req, i) => verifyExactHermitianPsdFactor(req, proofs[i]!));
    if (replays.some((x) => !x.certificate))
      return { status: 'dephasing-SDP-PSD-witness-withheld' as const, scope, certificate: null };
    const trace = B.reduce(
        (z, row, i) => row.reduce((s, v, j) => A.cadd(s, A.cmul(v, X[j]![i]!)), z),
        A.zero,
      ),
      dual = y.reduce((s, v) => A.add(s, v), A.f(0n));
    if (trace.im.n !== 0n) throw new Error('Hermitian SDP objective not real');
    const lower = A.scale(trace.re, 1n, BigInt(d * d)),
      upper = A.scale(dual, 1n, BigInt(d * d)),
      gap = A.sub(upper, lower);
    if (gap.n < 0n) throw new Error('Primal-dual feasibility implies weak duality');
    const exact = gap.n === 0n;
    return {
      status: exact
        ? ('certified-exact-complex-dephasing-cell-optimum' as const)
        : ('certified-complex-dephasing-cell-optimality-bracket' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(
            JSON.stringify([
              r,
              proofs,
              serializeSignedRational(lower),
              serializeSignedRational(upper),
            ]),
          )
          .digest('hex'),
        logicalDimension: d,
        cellWeight: serializeSignedRational(q.re),
        primalFidelity: serializeSignedRational(lower),
        dualFidelityUpperBound: serializeSignedRational(upper),
        optimalityGap: serializeSignedRational(gap),
        exactOptimum: exact ? serializeSignedRational(lower) : null,
        primalRank: replays[1]!.certificate!.rank,
        psdProofs: proofs,
        independentPsdReplays: replays,
        unrestrictedCellRecoveryOptimalityEstablished: exact,
        hardwareRecoveryExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-SDP-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
