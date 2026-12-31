import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type {
  FiniteAffineParityResourceBoundRequest,
  certifyFiniteAffineParityResourceBound,
} from './finite-affine-parity-resource-bound.js';
export type FiniteAffineParityResourceBoundReport = ReturnType<
  typeof certifyFiniteAffineParityResourceBound
>;
/** Independently compute complex affine design rank by row elimination,
 * verify orthogonal witness cardinality and span inclusion, then compute
 * every parity error directly from its signed inner products. */
export function verifyFiniteAffineParityResourceBound(
  input: FiniteAffineParityResourceBoundRequest,
  claimed: FiniteAffineParityResourceBoundReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.inputBits,
    d = r.encodingRows[0]?.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 8) ||
    !safe(d, 1, 64) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxWords, 1, 256) ||
    r.encodingRows.length !== 2 ** n ||
    r.encodingRows.some((row) => row.length !== d)
  )
    throw new RangeError('Invalid bounded affine parity resource replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    N = 2 ** n,
    A = boundedComplexRational(b),
    ser = serializeSignedRational,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    zero = (v: GaussianRational) => v.re.n === 0n && v.im.n === 0n,
    same = (v: GaussianRational, w: GaussianRational) =>
      v.re.n === w.re.n && v.re.d === w.re.d && v.im.n === w.im.n && v.im.d === w.im.d;
  if (
    N > r.maxWords ||
    c.inputWords !== N ||
    c.encodingCoordinates !== d ||
    c.parityRows.length !== N ||
    c.orthogonalBasis.length !== c.affineRank ||
    c.affineRank < 1 ||
    c.affineRank > Math.min(N, d + 1) ||
    c.orthogonalBasis.some((row) => row.length !== N)
  )
    return mismatch('complete common-affine certificate dimensions differ');
  try {
    const design = r.encodingRows.map((row) => [A.one, ...row.map(A.pc)]),
      matrix = design.map((row) => [...row]);
    let rank = 0;
    for (let j = 0; j < d + 1 && rank < N; j++) {
      const i = matrix.findIndex((row, k) => k >= rank && !zero(row[j]!));
      if (i < 0) continue;
      [matrix[rank], matrix[i]] = [matrix[i]!, matrix[rank]!];
      const pivot = matrix[rank]![j]!,
        norm = A.norm(pivot),
        inv = A.cscale(A.conj(pivot), norm.d, norm.n);
      for (let k = rank + 1; k < N; k++) {
        if (zero(matrix[k]![j]!)) continue;
        const value = A.cmul(matrix[k]![j]!, inv);
        for (let col = j; col < d + 1; col++)
          matrix[k]![col] = A.cadd(
            matrix[k]![col]!,
            A.cscale(A.cmul(value, matrix[rank]![col]!), -1n),
          );
      }
      rank++;
    }
    if (rank !== c.affineRank) return mismatch('independent affine design rank differs');
    const basis = c.orthogonalBasis.map((row) => row.map(A.pc)),
      norms = basis.map((row) => A.normV(row));
    if (norms.some((x) => x.n === 0n)) return mismatch('zero vector in orthogonal basis');
    for (let i = 0; i < rank; i++)
      for (let j = 0; j < i; j++)
        if (!zero(A.dot(basis[i]!, basis[j]!))) return mismatch('basis is not orthogonal');
    // Span inclusion together with rank equality certifies exact same span.
    for (let j = 0; j < d + 1; j++) {
      const col = design.map((row) => row[j]!),
        coeff = basis.map((u, k) => A.cscale(A.dot(u, col), norms[k]!.d, norms[k]!.n));
      for (let i = 0; i < N; i++) {
        const rebuilt = basis.reduce((sum, u, k) => A.cadd(sum, A.cmul(u[i]!, coeff[k]!)), A.zero);
        if (!same(rebuilt, col[i]!))
          return mismatch('orthogonal witness does not span original affine design');
      }
    }
    const odd = (k: number) => {
      let x = 0;
      while (k) {
        x ^= 1;
        k &= k - 1;
      }
      return x === 1;
    };
    let sum = A.f(0n),
      worst = A.f(0n);
    for (let mask = 0; mask < N; mask++) {
      let captured = A.f(0n);
      for (const [j, u] of basis.entries()) {
        let inner = A.zero;
        for (let x = 0; x < N; x++)
          inner = A.cadd(inner, A.cscale(u[x]!, odd(mask & x) ? -1n : 1n));
        captured = A.add(captured, A.scale(A.norm(inner), norms[j]!.d, norms[j]!.n * BigInt(N)));
      }
      const e = A.sub(A.f(1n), captured);
      if (
        e.n < 0n ||
        e.n > e.d ||
        JSON.stringify(c.parityRows[mask]) !==
          JSON.stringify({ parityMask: mask, minimumUniformSquaredResponseError: ser(e) })
      )
        return mismatch('parity projection residual differs');
      sum = A.add(sum, e);
      if (e.n * worst.d > worst.n * e.d) worst = e;
    }
    if (
      sum.n !== BigInt(N - rank) * sum.d ||
      JSON.stringify([
        c.sumMinimumSquaredErrors,
        c.meanMinimumSquaredError,
        c.worstParityMinimumSquaredError,
        c.allParitiesExactlyRepresentable,
        c.minimumCoordinatesForUniversalExactAffineCode,
        c.physicalDeviceRealizabilityEstablished,
      ]) !==
        JSON.stringify([
          ser(sum),
          ser(A.scale(sum, 1n, BigInt(N))),
          ser(worst),
          rank === N,
          N - 1,
          false,
        ])
    )
      return mismatch('trace rank identity or universal coordinate bound differs');
    return {
      status: 'verified-finite-affine-parity-resource-bound' as const,
      certificate: {
        affineRank: rank,
        meanMinimumSquaredError: ser(A.scale(sum, 1n, BigInt(N))),
        worstParityMinimumSquaredError: ser(worst),
        minimumCoordinatesForUniversalExactAffineCode: N - 1,
        physicalDeviceRealizabilityEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'affine-parity-resource-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
