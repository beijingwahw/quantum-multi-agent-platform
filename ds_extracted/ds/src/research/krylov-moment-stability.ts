import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyKrylovChebyshevMoments,
  type KrylovChebyshevMomentRequest,
} from './krylov-chebyshev-moment-certificate.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface KrylovMomentStabilityRequest {
  readonly nominal: KrylovChebyshevMomentRequest;
  readonly momentHalfWidths: readonly Fraction[];
  readonly minimumOverlapEigenvalue: Fraction;
}
/** Robust sufficient spectral-positivity and overlap conditioning guarantee
 * for a declared moment box. Shared moment coefficients are combined
 * before error propagation, retaining exact cancellation. */
export function certifyKrylovMomentStability(r: KrylovMomentStabilityRequest) {
  const nominal = certifyKrylovChebyshevMoments(r.nominal),
    m = r.nominal.basisSize;
  if (r.momentHalfWidths.length !== 2 * m)
    throw new RangeError('Incomplete Chebyshev moment uncertainty box');
  const a = boundedComplexRational(r.nominal.maxRationalBits),
    zero = a.f(0n);
  const parse = (x: Fraction) =>
    a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const widths = r.momentHalfWidths.map(parse),
    floor = parse(r.minimumOverlapEigenvalue);
  if (widths.some((x) => x.n < 0n) || widths[0]!.n !== 0n || floor.n < 0n)
    throw new RangeError('Invalid normalized moment uncertainty or overlap floor');
  const common = {
    nominal,
    scope:
      'sufficient-exact-moment-box-overlap-conditioning-not-spectral-error-or-hardware' as const,
  };
  if (nominal.status !== 'necessary-moment-positivity-certified')
    return { ...common, status: 'nominal-moments-inconsistent' as const, checks: null };
  function coefficients(i: number, j: number, kind: 'overlap' | 'plus' | 'minus') {
    const coeff = new Map<number, bigint>();
    const add = (k: number, v: bigint) => coeff.set(k, (coeff.get(k) ?? 0n) + v);
    for (const k of [i + j, Math.abs(i - j)]) {
      add(k, 2n);
      if (kind !== 'overlap') {
        const sign = kind === 'plus' ? 1n : -1n;
        add(k + 1, sign);
        add(Math.abs(k - 1), sign);
      }
    }
    return coeff;
  }
  const abs = (x: bigint) => (x < 0n ? -x : x);
  const max = (x: SignedRational, y: SignedRational) => (x.n * y.d >= y.n * x.d ? x : y);
  const error = (coeff: Map<number, bigint>) =>
    [...coeff].reduce((sum, [k, c]) => a.add(sum, a.scale(widths[k]!, abs(c), 4n)), zero);
  const sourceS = nominal.overlap.map((row) => row.map(parse)),
    sourceK = nominal.projectedHamiltonian.map((row) => row.map(parse));
  function check(kind: 'overlap' | 'plus' | 'minus') {
    let norm = zero;
    const rowBounds = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m }, (_, j) => error(coefficients(i, j, kind))).reduce(a.add, zero),
    );
    for (const b of rowBounds) norm = max(norm, b);
    const target = kind === 'overlap' ? floor : zero,
      shift = a.add(norm, target);
    const matrix = sourceS.map((row, i) =>
      row.map((v, j) => {
        const entry =
          kind === 'plus'
            ? a.add(v, sourceK[i]![j]!)
            : kind === 'minus'
              ? a.sub(v, sourceK[i]![j]!)
              : v;
        return i === j ? a.sub(entry, shift) : entry;
      }),
    );
    const pivots = [];
    let verified = true;
    for (let k = 0; k < m; k++) {
      const pivot = matrix[k]![k]!;
      pivots.push(serializeSignedRational(pivot));
      if (pivot.n < 0n) {
        verified = false;
        break;
      }
      if (pivot.n === 0n) {
        if (matrix[k]!.some((v, j) => j > k && v.n !== 0n)) {
          verified = false;
          break;
        }
        continue;
      }
      for (let i = k + 1; i < m; i++)
        for (let j = k + 1; j < m; j++)
          matrix[i]![j] = a.sub(
            matrix[i]![j]!,
            a.scale(a.mul(matrix[i]![k]!, matrix[k]![j]!), pivot.d, pivot.n),
          );
    }
    return {
      verified,
      entrywiseRowNormUpper: serializeSignedRational(norm),
      requiredEigenvalueFloor: serializeSignedRational(target),
      shiftedPivots: pivots,
    };
  }
  const overlap = check('overlap'),
    plus = check('plus'),
    minus = check('minus');
  return {
    ...common,
    status:
      overlap.verified && plus.verified && minus.verified
        ? ('uniform-moment-box-certified' as const)
        : ('uniform-moment-box-not-certified' as const),
    checks: { overlap, plus, minus },
  };
}
