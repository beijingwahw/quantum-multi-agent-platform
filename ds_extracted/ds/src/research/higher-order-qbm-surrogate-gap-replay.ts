import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyHigherOrderQbmClampingDenseAudit } from './higher-order-qbm-clamping-dense-audit-replay.js';
import type {
  HigherOrderQbmSurrogateGapRequest,
  certifyHigherOrderQbmSurrogateGap,
} from './higher-order-qbm-surrogate-gap.js';
export type HigherOrderQbmSurrogateGapReport = ReturnType<typeof certifyHigherOrderQbmSurrogateGap>;
/** Independently accumulate Taylor diagonal moments by repeatedly
 * applying the shifted sparse Pauli sum to each basis vector, rather
 * than multiplying dense matrices. Reconstruct rigorous ratio bounds. */
export function verifyHigherOrderQbmSurrogateGap(
  input: HigherOrderQbmSurrogateGapRequest,
  claimed: HigherOrderQbmSurrogateGapReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.denseRequest.model,
    A = boundedComplexRational(m.maximumIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    divide = (a: SignedRational, b: SignedRational) => A.f(a.n * b.d, a.d * b.n);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyHigherOrderQbmClampingDenseAudit(r.denseRequest, r.denseProof),
    source = r.denseRequest.compilation.certificate,
    K = r.maximumTaylorOrder,
    beta = f(r.inverseTemperature);
  if (
    !v.certificate ||
    !source ||
    beta.n < 0n ||
    !Number.isSafeInteger(K) ||
    K < 1 ||
    K > 100 ||
    !Number.isSafeInteger(r.maximumMatrixProducts) ||
    r.maximumMatrixProducts < 1 ||
    r.maximumMatrixProducts > 100000 ||
    2 * K > r.maximumMatrixProducts ||
    source.full.systemQubits > 4
  )
    return mismatch('bounded matrix proof or Taylor work cap differs');
  try {
    const offset = f(source.full.identityOffset),
      shift = A.add(
        offset.n < 0n ? A.neg(offset) : offset,
        f(source.full.shiftedPauliL1Normalization),
      ),
      bound = A.scale(A.mul(beta, shift), 2n);
    if (cmp(bound, A.f(BigInt(K + 2))) >= 0n)
      return mismatch('geometric Taylor tail cannot be bounded');
    function diagonal(
      report: NonNullable<
        HigherOrderQbmSurrogateGapRequest['denseRequest']['compilation']['certificate']
      >['full'],
    ) {
      const n = 2 ** report.systemQubits,
        constant = A.mul(beta, A.sub(shift, f(report.identityOffset))),
        terms = report.nonidentityTerms.map((t) => ({
          word: t.word,
          value: A.neg(A.mul(beta, f(t.coefficient))),
        }));
      const apply = (vec: GaussianRational[]) => {
        const out = vec.map((x) => ({ re: A.mul(x.re, constant), im: A.mul(x.im, constant) }));
        for (const t of terms)
          for (let x = 0; x < n; x++) {
            let y = x,
              val: GaussianRational = {
                re: A.mul(vec[x]!.re, t.value),
                im: A.mul(vec[x]!.im, t.value),
              };
            for (let i = 0; i < t.word.length; i++) {
              const op = t.word[i]!,
                bit = (x >> i) & 1;
              if (op === 'Z' && bit) val = A.cscale(val, -1n);
              if (op === 'X' || op === 'Y') y ^= 1 << i;
              if (op === 'Y') val = A.cmul(val, { re: A.f(0n), im: A.f(bit ? -1n : 1n) });
            }
            out[y] = A.cadd(out[y]!, val);
          }
        return out;
      };
      return Array.from({ length: n }, (_, index) => {
        let vec = Array.from({ length: n }, (_, i) => (i === index ? A.one : A.zero)),
          value = A.one;
        for (let k = 1; k <= K; k++) {
          vec = apply(vec).map((x) => A.cscale(x, 1n, BigInt(k)));
          value = A.cadd(value, vec[index]!);
        }
        if (value.im.n !== 0n || value.re.n <= 0n)
          throw new Error('Projected exponential diagonal invariant');
        return value.re;
      });
    }
    const full = diagonal(source.full),
      hidden = diagonal(source.projected),
      L = m.labelQubits.length,
      label = m.labelBits.reduce<number>((s, b, i) => s + b * 2 ** i, 0),
      direct = full.filter((_, i) => i % 2 ** L === label).reduce(A.add, A.f(0n)),
      projected = hidden.reduce(A.add, A.f(0n)),
      den = full.reduce(A.add, A.f(0n));
    let pow = A.f(1n),
      factorial = 1n;
    for (let i = 1; i <= K + 1; i++) {
      pow = A.mul(pow, bound);
      factorial *= BigInt(i);
    }
    const tail = divide(
        A.scale(pow, 1n, factorial),
        A.sub(A.f(1n), A.scale(bound, 1n, BigInt(K + 2))),
      ),
      upperDen = A.add(den, A.scale(tail, BigInt(full.length))),
      upperNumeratorAddon = A.scale(tail, BigInt(hidden.length)),
      intervals = (n: SignedRational) => {
        const lo = divide(n, upperDen),
          raw = divide(A.add(n, upperNumeratorAddon), den);
        return { lo, hi: cmp(raw, A.f(1n)) > 0n ? A.f(1n) : raw };
      },
      trueRange = intervals(direct),
      surrogateRange = intervals(projected),
      strict = cmp(trueRange.lo, surrogateRange.hi) > 0n,
      wire = (x: { lo: SignedRational; hi: SignedRational }) => ({
        lower: serializeSignedRational(x.lo),
        upper: serializeSignedRational(x.hi),
      }),
      gap = serializeSignedRational(strict ? A.sub(trueRange.lo, surrogateRange.hi) : A.f(0n));
    if (
      !Object.is(p.status, 'certified-higher-order-QBM-surrogate-gap') ||
      !Object.is(p.scope, 'finite-QBM-true-versus-projected-Gibbs-probability-interval') ||
      JSON.stringify([
        c.trueLabelProbability,
        c.projectedSurrogateProbability,
        c.strictSurrogateGapEstablished,
        c.rigorousProbabilityGapLower,
        c.commonShift,
        c.scaledSpectralNormUpper,
        c.matrixExponentialTailUpper,
        c.taylorOrder,
        c.independentDenseReplay,
        c.exactLossGradientEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          wire(trueRange),
          wire(surrogateRange),
          strict,
          gap,
          serializeSignedRational(shift),
          serializeSignedRational(bound),
          serializeSignedRational(tail),
          K,
          v,
          false,
          false,
        ])
    )
      return mismatch('probability interval or strict gap evidence differs');
    return {
      status: 'verified-higher-order-QBM-surrogate-gap' as const,
      certificate: {
        trueLabelProbability: wire(trueRange),
        projectedSurrogateProbability: wire(surrogateRange),
        strictSurrogateGapEstablished: strict,
        rigorousProbabilityGapLower: gap,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-QBM-surrogate-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
