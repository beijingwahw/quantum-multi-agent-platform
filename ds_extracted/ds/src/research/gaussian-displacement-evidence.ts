import { createHash } from 'node:crypto';
import { integerSymmetricInertia } from '../utils/rational-inertia.js';
/** A centered pure Gaussian reference and declared PSD displacement covariance
 * R/2 in vacuum variance 1/2 units, q...q,p...p ordering.
 * arXiv:2604.07804v2 Lemma 14 (Eq.231) and P-classicality criterion. */
export interface GaussianDisplacementEvidenceRequest {
  readonly contextId: string;
  readonly modes: number;
  readonly pureCovarianceNumerators: ReadonlyArray<readonly number[]>;
  readonly pureCovarianceDenominator: number;
  readonly displacementRNumerators: ReadonlyArray<readonly number[]>;
  readonly displacementRDenominator: number;
  readonly maxTvd: { readonly numerator: number; readonly denominator: number };
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const S = 1n << 128n;
const sqrtFloor = (x: bigint) => {
  let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const z = (y + x / y) >> 1n;
    if (z >= y) return y;
    y = z;
  }
};
const sqrt3Upper = sqrtFloor(3n * S * S) + 1n;
export function evaluateGaussianDisplacementEvidence(r: GaussianDisplacementEvidenceRequest) {
  const {
    contextId,
    modes,
    pureCovarianceNumerators: vInput,
    pureCovarianceDenominator: vd,
    displacementRNumerators: rInput,
    displacementRDenominator: rd,
    maxTvd,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !pos(modes) ||
    modes > 4 ||
    !pos(vd) ||
    !pos(rd) ||
    !nonneg(maxTvd.numerator) ||
    !pos(maxTvd.denominator) ||
    maxTvd.numerator > maxTvd.denominator
  )
    throw new RangeError('Invalid bounded Gaussian displacement model');
  const n = 2 * modes,
    Vd = BigInt(vd),
    Rd = BigInt(rd);
  const matrix = (m: ReadonlyArray<readonly number[]>) => {
    if (!isArray(m) || m.length !== n)
      throw new RangeError('Invalid Gaussian covariance dimension');
    return Array.from(m, (row) => {
      if (!isArray(row) || row.length !== n || !Array.from(row).every(Number.isSafeInteger))
        throw new RangeError('Invalid rational covariance row');
      return Array.from(row, BigInt);
    });
  };
  const V = matrix(vInput),
    R = matrix(rInput),
    vInertia = integerSymmetricInertia(V),
    rInertia = integerSymmetricInertia(R);
  if (vInertia.positive !== n) throw new RangeError('Pure covariance must be positive definite');
  if (rInertia.negative !== 0) throw new RangeError('Displacement R must be PSD');
  const omega = (i: number, j: number) =>
    i < modes && j === i + modes ? 1n : i >= modes && j === i - modes ? -1n : 0n;
  const partner = (i: number) => (i < modes ? i + modes : i - modes);
  const sign = (i: number) => (i < modes ? 1n : -1n);
  // Purity V Omega V=Omega/4 for a positive covariance in these units.
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      let value = 0n;
      for (let k = 0; k < n; k++) value += V[i]![k]! * sign(k) * V[partner(k)]![j]!;
      if (4n * value !== Vd * Vd * omega(i, j))
        throw new RangeError(
          'Declared covariance does not satisfy pure Gaussian symplectic identity',
        );
    }
  // V^-1 = -4 Omega V Omega. The signed permutation structure avoids numerical inversion.
  const inverse = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => 4n * sign(i) * sign(j) * V[partner(i)]![partner(j)]!),
  );
  let trace = 0n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) trace += inverse[i]![j]! * R[j]![i]!;
  if (trace < 0n) throw new Error('Positive trace invariant failed');
  const traceDen = Vd * Rd;
  const boundDen = 16n * S * traceDen,
    boundNum = trace * (sqrt3Upper + S),
    clipped = boundNum < boundDen ? boundNum : boundDen;
  const pClassical = integerSymmetricInertia(
    V.map((row, i) => row.map((v, j) => 2n * Rd * v + Vd * R[i]![j]! - (i === j ? Vd * Rd : 0n))),
  );
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, modes, vInput, vd, rInput, rd, maxTvd }))
      .digest('hex'),
    traceInverseNoise: { numerator: trace.toString(), denominator: traceDen.toString() },
    tvdUpper: { numerator: clipped.toString(), denominator: boundDen.toString() },
    tvdBudgetCertified: clipped * BigInt(maxTvd.denominator) <= boundDen * BigInt(maxTvd.numerator),
    outputPClassicalCertified: pClassical.negative === 0,
    pClassicalInertia: pClassical,
  };
}
