import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface AffineEncodingWalshObstructionRequest {
  readonly inputBits: number;
  /** All input words in binary integer index order. Each target is a complex field vector. */
  readonly targets: ReadonlyArray<readonly GaussianRationalInput[]>;
  /** Degree-one is independently additive preparation; higher degrees are explicitly allowed joint preparation. */
  readonly maximumEncodingDegree: number;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
const popcount = (v: number) => {
  let count = 0;
  for (; v; v &= v - 1) count++;
  return count;
};
/** Exact orthogonal projection of a full target table onto Walsh degree
 * ≤ k. Its spectral tail is a universal uniform mean-square lower bound
 * for fixed affine maps on encodings in that class, not a quantum channel bound. */
export function certifyAffineEncodingWalshObstruction(
  input: AffineEncodingWalshObstructionRequest,
) {
  const r = structuredClone(input),
    scope = 'uniform-complex-field-vector-MSE-under-declared-Walsh-degree-affine-encoding' as const;
  const safe = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !safe(r.inputBits, 1, 12) ||
    !safe(r.maximumEncodingDegree, 0, r.inputBits) ||
    !safe(r.maxWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded affine Walsh target model');
  const n = 2 ** r.inputBits,
    d = r.targets[0]?.length ?? 0;
  if (r.targets.length !== n || !safe(d, 1, 32) || r.targets.some((row) => row.length !== d))
    throw new RangeError('Incomplete original affine field target table');
  const requiredWork = n * d * (2 * r.inputBits + 8);
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, scope, requiredWork, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    transform = (rows: Array<Array<ReturnType<typeof a.pc>>>) => {
      for (let stride = 1; stride < n; stride *= 2)
        for (let start = 0; start < n; start += stride * 2)
          for (let j = 0; j < stride; j++) {
            const x = rows[start + j]!,
              y = rows[start + j + stride]!;
            rows[start + j] = x.map((v, k) => a.cadd(v, y[k]!));
            rows[start + j + stride] = x.map((v, k) => a.cadd(v, a.cscale(y[k]!, -1n)));
          }
      return rows;
    };
  const coefficients = transform(r.targets.map((row) => row.map(a.pc))).map((row) =>
    row.map((v) => a.cscale(v, 1n, BigInt(n))),
  );
  let tail = a.f(0n);
  const powers = Array.from({ length: r.inputBits + 1 }, () => a.f(0n));
  for (const [mask, row] of coefficients.entries()) {
    const k = popcount(mask),
      power = a.normV(row);
    powers[k] = a.add(powers[k]!, power);
    if (k > r.maximumEncodingDegree) tail = a.add(tail, power);
  }
  const projected = transform(
    coefficients.map((row, mask) =>
      popcount(mask) <= r.maximumEncodingDegree ? [...row] : row.map(() => a.zero),
    ),
  );
  let realized = a.f(0n),
    maximum = a.f(0n);
  for (const [i, row] of projected.entries()) {
    const e = a.normV(row.map((v, j) => a.cadd(v, a.cscale(a.pc(r.targets[i]![j]!), -1n))));
    realized = a.add(realized, e);
    if (a.sub(e, maximum).n > 0n) maximum = e;
  }
  realized = a.scale(realized, 1n, BigInt(n));
  if (a.sub(realized, tail).n !== 0n)
    throw new Error('Exact Parseval target projection replay mismatch');
  return {
    status: 'certified-affine-encoding-Walsh-obstruction' as const,
    scope,
    requiredWork,
    certificate: {
      coefficients: coefficients.map((row) => row.map(a.serialize)),
      powerByDegree: powers.map(serializeSignedRational),
      minimumUniformMeanSquaredError: serializeSignedRational(tail),
      minimumWorstCaseSquaredErrorLowerBound: serializeSignedRational(tail),
      degreeRestrictedProjection: projected.map((row) => row.map(a.serialize)),
      projectionWorstCaseSquaredError: serializeSignedRational(maximum),
      exactTargetInDegreeClass: tail.n === 0n,
      physicalNetworkRealizabilityEstablished: false as const,
      quantumStateErrorBoundEstablished: false as const,
    },
  };
}
