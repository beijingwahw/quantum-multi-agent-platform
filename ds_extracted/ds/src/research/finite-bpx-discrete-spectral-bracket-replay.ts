import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import type {
  FiniteBpxDiscreteSpectralBracketRequest,
  certifyFiniteBpxDiscreteSpectralBracket,
} from './finite-bpx-discrete-spectral-bracket.js';
export type FiniteBpxDiscreteSpectralBracketReport = ReturnType<
  typeof certifyFiniteBpxDiscreteSpectralBracket
>;
/** Replay BPX R directly with closed-form tensor-product hat functions
 * instead of recursive prolongation, and prove the supplied inverse and
 * exact congruence PSD witnesses against the independently built grid. */
export function verifyFiniteBpxDiscreteSpectralBracket(
  input: FiniteBpxDiscreteSpectralBracketRequest,
  claimed: FiniteBpxDiscreteSpectralBracketReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.spatialDimension,
    L = r.finestLevel,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (!safe(d, 1, 4) || !safe(L, 1, 5) || !safe(b, 1, 4096) || !safe(r.maxFineNodes, 1, 64))
    throw new RangeError('Invalid bounded BPX spectral replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    grid = 2 ** L - 1,
    N = grid ** d,
    A = boundedComplexRational(b),
    zero = A.f(0n),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    ser = (M: ReadonlyArray<readonly SignedRational[]>) =>
      M.map((row) =>
        row.map((x) => ({
          realNumerator: x.n.toString(),
          imaginaryNumerator: '0',
          denominator: x.d.toString(),
        })),
      );
  if (
    N > r.maxFineNodes ||
    c.fineNodes !== N ||
    c.laplacianInverse.length !== N ||
    c.laplacianInverse.some((row) => row.length !== N)
  )
    return mismatch('complete grid population differs');
  try {
    const lo = f(r.lambdaLower),
      hi = f(r.lambdaUpper);
    if (lo.n <= 0n || lo.n * hi.d > hi.n * lo.d)
      throw new RangeError('Invalid positive BPX eigenvalue bounds');
    const indices = Array.from({ length: N }, (_, i) =>
        Array.from({ length: d }, (_, j) => 1 + (Math.floor(i / grid ** j) % grid)),
      ),
      K = indices.map((x, i) =>
        indices.map((y, j) =>
          A.f(
            i === j
              ? BigInt(2 * d)
              : x.reduce((s, v, k) => s + Math.abs(v - y[k]!), 0) === 1
                ? -1n
                : 0n,
          ),
        ),
      ),
      R = Array.from({ length: N }, () => Array.from({ length: N }, () => zero));
    for (let l = 1; l <= L; l++) {
      const ratio = 2 ** (L - l),
        coarse = 2 ** l - 1,
        power = (L - l) * (2 - d),
        weight = power >= 0 ? A.f(1n << BigInt(power)) : A.f(1n, 1n << BigInt(-power)),
        J = Array.from({ length: grid }, (_, i) =>
          Array.from({ length: coarse }, (_, j) =>
            A.f(BigInt(Math.max(0, ratio - Math.abs(i + 1 - ratio * (j + 1)))), BigInt(ratio)),
          ),
        ),
        overlap = J.map((x) =>
          J.map((y) => x.reduce((s, v, k) => A.add(s, A.mul(v, y[k]!)), zero)),
        );
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          let value = weight;
          for (let k = 0; k < d; k++)
            value = A.mul(value, overlap[indices[i]![k]! - 1]![indices[j]![k]! - 1]!);
          R[i]![j] = A.add(R[i]![j]!, value);
        }
    }
    if (
      JSON.stringify(c.dimensionlessLaplacian) !== JSON.stringify(ser(K)) ||
      JSON.stringify(c.dimensionlessBpx) !== JSON.stringify(ser(R))
    )
      return mismatch('closed-form BPX operators differ');
    if (
      verifyExactHermitianPsdFactor({ matrix: ser(K), maxIntegerBits: b }, c.laplacianProof)
        .certificate?.rank !== N
    )
      return mismatch('positive definite Laplacian proof withheld');
    const KI = c.laplacianInverse.map((row) => row.map((x) => A.pc(x)));
    if (KI.some((row) => row.some((x) => x.im.n !== 0n)))
      return mismatch('nonreal claimed inverse');
    const inverse = KI.map((row) => row.map((x) => x.re));
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const z = K[i]!.reduce((s, x, k) => A.add(s, A.mul(x, inverse[k]![j]!)), zero);
        if (z.n !== (i === j ? z.d : 0n))
          return mismatch('claimed exact Laplacian inverse differs');
      }
    const low = R.map((row, i) => row.map((x, j) => A.sub(x, A.mul(lo, inverse[i]![j]!)))),
      high = R.map((row, i) => row.map((x, j) => A.sub(A.mul(hi, inverse[i]![j]!), x)));
    if (
      !verifyExactHermitianPsdFactor(
        { matrix: ser(low), maxIntegerBits: b },
        c.lowerCongruenceProof,
      ).certificate ||
      !verifyExactHermitianPsdFactor(
        { matrix: ser(high), maxIntegerBits: b },
        c.upperCongruenceProof,
      ).certificate
    )
      return mismatch('congruence PSD bracket replay withheld');
    const columns = Array.from({ length: L }, (_, i) => (2 ** (i + 1) - 1) ** d).reduce(
        (s, x) => s + x,
        0,
      ),
      condition = serializeSignedRational(A.scale(hi, lo.d, lo.n));
    if (
      JSON.stringify([
        c.multilevelColumns,
        c.positiveSpectrumRank,
        c.gramNullity,
        c.lambdaLower,
        c.lambdaUpper,
        c.positiveSpectrumConditionUpper,
        c.quantumCircuitConstructed,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        columns,
        N,
        columns - N,
        serializeSignedRational(lo),
        serializeSignedRational(hi),
        condition,
        false,
        false,
      ])
    )
      return mismatch('positive spectrum rank or bound differs');
    return {
      status: 'verified-finite-BPX-positive-spectrum-bracket' as const,
      certificate: {
        fineNodes: N,
        positiveSpectrumRank: N,
        gramNullity: columns - N,
        positiveSpectrumConditionUpper: condition,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'BPX-spectral-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
