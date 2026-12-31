import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface FiniteAffineParityResourceBoundRequest {
  readonly inputBits: number;
  readonly encodingRows: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxWords: number;
  readonly maxIntegerBits: number;
}
/** Exact finite common-code parity resource bound. Build an orthogonal
 * basis of the affine column space by rational Gram-Schmidt without
 * square roots. Walsh coefficients give each parity's projection energy.
 * Sum of uniform normalized residuals equals number of tasks minus rank.
 * No claim about state preparation cost or physical optical realization. */
export function certifyFiniteAffineParityResourceBound(
  input: FiniteAffineParityResourceBoundRequest,
) {
  const r = structuredClone(input),
    n = r.inputBits,
    d = r.encodingRows[0]?.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'exact-common-affine-code-all-parity-resource-bound' as const;
  if (
    !safe(n, 1, 8) ||
    !safe(d, 1, 64) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxWords, 1, 256) ||
    r.encodingRows.length !== 2 ** n ||
    r.encodingRows.some((row) => row.length !== d)
  )
    throw new RangeError('Invalid bounded common-affine parity resource request');
  const N = 2 ** n;
  if (N > r.maxWords)
    return {
      status: 'affine-parity-resource-word-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(b),
    ser = serializeSignedRational,
    one = A.f(1n);
  try {
    const E = r.encodingRows.map((row) => row.map(A.pc)),
      columns = [
        Array.from({ length: N }, () => A.one),
        ...Array.from({ length: d }, (_, j) => E.map((row) => row[j]!)),
      ],
      basis: GaussianRational[][] = [];
    for (const column of columns) {
      let v = [...column];
      for (const u of basis) {
        const inner = A.dot(u, v),
          norm = A.normV(u),
          coef = A.cscale(inner, norm.d, norm.n);
        v = v.map((x, i) => A.cadd(x, A.cscale(A.cmul(u[i]!, coef), -1n)));
      }
      if (A.normV(v).n !== 0n) basis.push(v);
    }
    const norms = basis.map((u) => A.normV(u)),
      rows = [];
    let sum = A.f(0n),
      max = A.f(0n);
    const transform = (v: readonly GaussianRational[]) => {
      const out = [...v];
      for (let bit = 1; bit < N; bit *= 2)
        for (let l = 0; l < N; l += 2 * bit)
          for (let k = 0; k < bit; k++) {
            const i = l + k,
              j = i + bit,
              u = out[i]!,
              x = out[j]!;
            out[i] = A.cadd(u, x);
            out[j] = A.cadd(u, A.cscale(x, -1n));
          }
      return out;
    };
    const W = basis.map(transform);
    for (let mask = 0; mask < N; mask++) {
      let captured = A.f(0n);
      for (const [j, row] of W.entries())
        captured = A.add(
          captured,
          A.scale(A.norm(row[mask]!), norms[j]!.d, norms[j]!.n * BigInt(N)),
        );
      const residual = A.sub(one, captured);
      if (residual.n < 0n || residual.n > residual.d)
        throw new Error('Orthogonal parity projection invariant');
      sum = A.add(sum, residual);
      if (residual.n * max.d > max.n * residual.d) max = residual;
      rows.push({ parityMask: mask, minimumUniformSquaredResponseError: ser(residual) });
    }
    if (sum.n !== BigInt(N - basis.length) * sum.d)
      throw new Error('Affine parity trace rank invariant');
    return {
      status: 'certified-finite-affine-parity-resource-bound' as const,
      scope,
      certificate: {
        inputWords: N,
        encodingCoordinates: d,
        affineRank: basis.length,
        orthogonalBasis: basis.map((row) => row.map(A.serialize)),
        parityRows: rows,
        sumMinimumSquaredErrors: ser(sum),
        meanMinimumSquaredError: ser(A.scale(sum, 1n, BigInt(N))),
        worstParityMinimumSquaredError: ser(max),
        allParitiesExactlyRepresentable: basis.length === N,
        minimumCoordinatesForUniversalExactAffineCode: N - 1,
        physicalDeviceRealizabilityEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'affine-parity-resource-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
