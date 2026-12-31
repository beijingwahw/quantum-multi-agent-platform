import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import {
  certifyCanonicalGeneratorCovariance,
  type CanonicalGeneratorCovarianceRequest,
} from './canonical-generator-covariance.js';

/** Conditional complete positivity criterion for an exactly declared finite
 * trace-annihilating, Hermiticity-preserving generator. The Choi form is
 * restricted to the complement of the (unnormalized) identity vector. */
export function certifyTimeLocalGeneratorGksl(r: CanonicalGeneratorCovarianceRequest) {
  const canonical = certifyCanonicalGeneratorCovariance(r),
    d = r.dimension;
  const a = boundedComplexRational(r.maxRationalBits);
  const images = r.generatorImages.map((m) => m.map((row) => row.map(a.pc)));
  const choi = (i: number, j: number) =>
    images[Math.floor(i / d) * d + Math.floor(j / d)]![i % d]![j % d]!;
  // Sparse basis spanning the entire identity-orthogonal subspace.
  const basis: Array<Array<{ index: number; coefficient: bigint }>> = [];
  for (let j = 0; j < d; j++)
    for (let k = 0; k < d; k++) {
      if (j !== k) basis.push([{ index: j * d + k, coefficient: 1n }]);
    }
  for (let j = 0; j < d - 1; j++)
    basis.push([
      { index: j * d + j, coefficient: 1n },
      { index: d * d - 1, coefficient: -1n },
    ]);
  const form = basis.map((v) =>
    basis.map((w) =>
      v.reduce(
        (sum, x) =>
          w.reduce(
            (s, y) => a.cadd(s, a.cscale(choi(x.index, y.index), x.coefficient * y.coefficient)),
            sum,
          ),
        a.zero,
      ),
    ),
  );
  const eq = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const nonzero = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n;
  const m = form.map((row) => [...row]);
  const n = m.length,
    pivots = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (!eq(m[i]![j]!, a.conj(m[j]![i]!))) throw new Error('Conditional Choi form not Hermitian');
  const common = {
    canonical,
    conditionalChoiBasis: basis.map((v) =>
      v.map((x) => ({ index: x.index, coefficient: x.coefficient.toString() })),
    ),
    conditionalChoiForm: form.map((row) => row.map(a.serialize)),
    scope:
      'exact-instantaneous-conditional-complete-positivity-not-global-dynamics-or-hardware' as const,
  };
  let rank = 0;
  for (let k = 0; k < n; k++) {
    const pivot = m[k]![k]!.re;
    pivots.push(serializeSignedRational(pivot));
    if (pivot.n < 0n)
      return {
        ...common,
        status: 'not-gksl-at-declared-time' as const,
        pivots,
        rank: null,
        witness: {
          kind: 'negative-schur-pivot' as const,
          index: k,
          value: serializeSignedRational(pivot),
        },
      };
    if (pivot.n === 0n) {
      const j = m[k]!.findIndex((v, i) => i > k && nonzero(v));
      if (j >= 0)
        return {
          ...common,
          status: 'not-gksl-at-declared-time' as const,
          pivots,
          rank: null,
          witness: {
            kind: 'zero-pivot-nonzero-row' as const,
            index: k,
            other: j,
            value: a.serialize(m[k]![j]!),
          },
        };
      continue;
    }
    rank++;
    for (let i = k + 1; i < n; i++)
      for (let j = k + 1; j < n; j++) {
        const correction = a.cscale(a.cmul(m[i]![k]!, m[k]![j]!), pivot.d, pivot.n);
        m[i]![j] = a.cadd(m[i]![j]!, a.cscale(correction, -1n));
      }
  }
  return { ...common, status: 'gksl-at-declared-time' as const, pivots, rank, witness: null };
}
