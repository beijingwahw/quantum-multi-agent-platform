import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  verifyHigherOrderQbmClampingDenseAudit,
  type HigherOrderQbmClampingDenseAuditReport,
} from './higher-order-qbm-clamping-dense-audit-replay.js';
import type { HigherOrderQbmClampingDenseAuditRequest } from './higher-order-qbm-clamping-dense-audit.js';
export interface HigherOrderQbmSurrogateGapRequest {
  readonly denseRequest: HigherOrderQbmClampingDenseAuditRequest;
  readonly denseProof: HigherOrderQbmClampingDenseAuditReport;
  readonly inverseTemperature: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maximumTaylorOrder: number;
  readonly maximumMatrixProducts: number;
}
/** Exact rational finite interval comparison of true Gibbs label
 * probability and the projected-Hamiltonian Golden-Thompson surrogate.
 * Shift both by the same scalar so the exponential scale cancels.
 * A positive semidefinite shifted matrix yields a positive Taylor
 * tail bounded by a geometric majorant. */
export function certifyHigherOrderQbmSurrogateGap(input: HigherOrderQbmSurrogateGapRequest) {
  const r = structuredClone(input),
    scope = 'finite-QBM-true-versus-projected-Gibbs-probability-interval' as const,
    m = r.denseRequest.model,
    A = boundedComplexRational(m.maximumIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    div = (a: SignedRational, b: SignedRational) => A.f(a.n * b.d, a.d * b.n);
  if (
    !Number.isSafeInteger(r.maximumTaylorOrder) ||
    r.maximumTaylorOrder < 1 ||
    r.maximumTaylorOrder > 100 ||
    !Number.isSafeInteger(r.maximumMatrixProducts) ||
    r.maximumMatrixProducts < 1 ||
    r.maximumMatrixProducts > 100000
  )
    return {
      status: 'higher-order-QBM-surrogate-invalid-budget' as const,
      scope,
      certificate: null,
    };
  const beta = f(r.inverseTemperature);
  if (beta.n < 0n) throw new RangeError('Negative QBM inverse temperature');
  const v = verifyHigherOrderQbmClampingDenseAudit(r.denseRequest, r.denseProof),
    c = r.denseRequest.compilation.certificate;
  if (!v.certificate || !c)
    return {
      status: 'higher-order-QBM-surrogate-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const N = c.full.systemQubits,
    L = m.labelQubits.length,
    H = c.projected.systemQubits;
  if (N > 4 || r.maximumTaylorOrder * 2 > r.maximumMatrixProducts)
    return {
      status: 'higher-order-QBM-surrogate-matrix-cap-withheld' as const,
      scope,
      certificate: null,
    };
  try {
    const offset = f(c.full.identityOffset),
      alpha = f(c.full.shiftedPauliL1Normalization),
      shift = A.add(offset.n < 0n ? A.neg(offset) : offset, alpha),
      bound = A.scale(A.mul(beta, shift), 2n);
    if (cmp(bound, A.f(BigInt(r.maximumTaylorOrder + 2))) >= 0n)
      return {
        status: 'higher-order-QBM-surrogate-tail-cap-withheld' as const,
        scope,
        certificate: null,
      };
    const table = {
        I: [A.one, A.zero, A.zero, A.one],
        X: [A.zero, A.one, A.one, A.zero],
        Y: [A.zero, { re: A.f(0n), im: A.f(-1n) }, { re: A.f(0n), im: A.f(1n) }, A.zero],
        Z: [A.one, A.zero, A.zero, { re: A.f(-1n), im: A.f(0n) }],
      },
      real = (x: SignedRational): GaussianRational => ({ re: x, im: A.f(0n) }),
      mul = (x: GaussianRational[][], y: GaussianRational[][]) =>
        x.map((row) =>
          row.map((_, j) => row.reduce((s, a, k) => A.cadd(s, A.cmul(a, y[k]![j]!)), A.zero)),
        );
    function taylor(
      report: NonNullable<
        HigherOrderQbmSurrogateGapRequest['denseRequest']['compilation']['certificate']
      >['full'],
    ) {
      const terms = report.nonidentityTerms.map((t) => ({
          word: [...t.word] as Array<keyof typeof table>,
          value: f(t.coefficient),
        })),
        size = 2 ** report.systemQubits;
      const B = Array.from({ length: size }, (_, y) =>
        Array.from({ length: size }, (_, x) => {
          let h = x === y ? real(f(report.identityOffset)) : A.zero;
          for (const t of terms) {
            let element = real(t.value);
            for (const [i, op] of t.word.entries())
              element = A.cmul(element, table[op][2 * ((y >> i) & 1) + ((x >> i) & 1)]!);
            h = A.cadd(h, element);
          }
          const shifted = A.cadd(x === y ? real(shift) : A.zero, A.cscale(h, -1n));
          return { re: A.mul(shifted.re, beta), im: A.mul(shifted.im, beta) };
        }),
      );
      let term = Array.from({ length: size }, (_, i) =>
          Array.from({ length: size }, (_, j) => (i === j ? A.one : A.zero)),
        ),
        sum = term.map((row) => [...row]);
      for (let k = 1; k <= r.maximumTaylorOrder; k++) {
        term = mul(term, B).map((row) => row.map((x) => A.cscale(x, 1n, BigInt(k))));
        sum = sum.map((row, i) => row.map((x, j) => A.cadd(x, term[i]![j]!)));
      }
      return sum.map((row, i) => {
        const x = row[i]!;
        if (x.im.n !== 0n || x.re.n <= 0n)
          throw new Error('Positive shifted Taylor diagonal invariant');
        return x.re;
      });
    }
    let first = A.f(1n);
    for (let k = 1; k <= r.maximumTaylorOrder + 1; k++)
      first = A.scale(A.mul(first, bound), 1n, BigInt(k));
    const tail = div(first, A.sub(A.f(1n), A.scale(bound, 1n, BigInt(r.maximumTaylorOrder + 2)))),
      full = taylor(c.full),
      hidden = taylor(c.projected),
      label = m.labelBits.reduce<number>((a, b, i) => a + b * 2 ** i, 0),
      count = 2 ** H,
      denomLow = full.reduce(A.add, A.f(0n)),
      denomHigh = A.add(denomLow, A.scale(tail, BigInt(full.length))),
      trueLow = Array.from({ length: count }, (_, i) => full[label + i * 2 ** L]!).reduce(
        A.add,
        A.f(0n),
      ),
      surrogateLow = hidden.reduce(A.add, A.f(0n)),
      interval = (low: SignedRational) => {
        const high = div(A.add(low, A.scale(tail, BigInt(count))), denomLow);
        return { lower: div(low, denomHigh), upper: cmp(high, A.f(1n)) > 0n ? A.f(1n) : high };
      },
      direct = interval(trueLow),
      surrogate = interval(surrogateLow),
      strict = cmp(direct.lower, surrogate.upper) > 0n,
      wire = (q: { lower: SignedRational; upper: SignedRational }) => ({
        lower: serializeSignedRational(q.lower),
        upper: serializeSignedRational(q.upper),
      });
    return {
      status: 'certified-higher-order-QBM-surrogate-gap' as const,
      scope,
      certificate: {
        trueLabelProbability: wire(direct),
        projectedSurrogateProbability: wire(surrogate),
        strictSurrogateGapEstablished: strict,
        rigorousProbabilityGapLower: strict
          ? serializeSignedRational(A.sub(direct.lower, surrogate.upper))
          : serializeSignedRational(A.f(0n)),
        commonShift: serializeSignedRational(shift),
        scaledSpectralNormUpper: serializeSignedRational(bound),
        matrixExponentialTailUpper: serializeSignedRational(tail),
        taylorOrder: r.maximumTaylorOrder,
        independentDenseReplay: v,
        exactLossGradientEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-QBM-surrogate-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
