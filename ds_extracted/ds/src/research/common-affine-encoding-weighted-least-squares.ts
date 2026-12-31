import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import {
  synthesizeCommonAffineEncoding,
  type CommonAffineEncodingSynthesisRequest,
} from './common-affine-encoding-synthesis.js';
import { verifyCommonAffineEncodingSynthesis } from './common-affine-encoding-synthesis-replay.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface CommonAffineEncodingWeightedLeastSquaresRequest {
  readonly model: CommonAffineEncodingSynthesisRequest;
  readonly positiveWordWeights: readonly Fraction[];
  readonly maximumWeightedMSEByTarget: readonly Fraction[];
  readonly maxIndependentRankWork: number;
  readonly maxLeastSquaresWork: number;
}
/** Exact weighted orthogonal projection onto the actual common encoder's
 * affine span. Strictly positive normalized weights ensure the verified
 * source basis has positive definite weighted Gram matrix. */
export function fitCommonAffineEncodingWeightedLeastSquares(
  input: CommonAffineEncodingWeightedLeastSquaresRequest,
) {
  const r = structuredClone(input),
    m = r.model,
    scope = 'finite-declared-positive-weighted-complex-field-affine-least-squares' as const;
  const n = m.wordCount,
    width = (m.inputEncoding[0]?.length ?? 0) + 1,
    t = m.targets[0]?.length ?? 0,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 256) ||
    !safe(width, 2, 33) ||
    !safe(t, 1, 64) ||
    r.positiveWordWeights.length !== n ||
    r.maximumWeightedMSEByTarget.length !== t ||
    !safe(r.maxIndependentRankWork, 1, 10000000) ||
    !safe(r.maxLeastSquaresWork, 1, 10000000)
  )
    throw new RangeError('Invalid declared weighted common affine fit model');
  const proof = synthesizeCommonAffineEncoding(m),
    rankReplay = verifyCommonAffineEncodingSynthesis(m, proof, r.maxIndependentRankWork);
  if (!proof.certificate || !rankReplay.certificate)
    return {
      status: 'weighted-common-affine-source-rank-withheld' as const,
      scope,
      certificate: null,
    };
  const rank = rankReplay.certificate.sourceRank,
    basis = proof.certificate.pivotColumns,
    work = n * rank * (rank + t) + rank * rank * (rank + t + 4) + n * width * t * 4;
  if (work > r.maxLeastSquaresWork)
    return {
      status: 'weighted-common-affine-fit-work-withheld' as const,
      scope,
      certificate: null,
    };
  const a = boundedComplexRational(m.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    fraction = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const weights = r.positiveWordWeights.map(fraction),
    caps = r.maximumWeightedMSEByTarget.map(fraction);
  if (
    weights.some((x) => x.n <= 0n) ||
    a.sub(weights.reduce(a.add, zero), one).n !== 0n ||
    caps.some((x) => x.n < 0n)
  )
    throw new RangeError(
      'Original word weights must be strictly positive normalized and error caps nonnegative',
    );
  const A = m.inputEncoding.map((row) => [a.one, ...row.map(a.pc)]),
    Y = m.targets.map((row) => row.map(a.pc));
  const B = A.map((row) => basis.map((j) => row[j]!));
  const dot = (u: number, v: number, target: boolean) =>
    B.reduce(
      (s, row, i) =>
        a.cadd(
          s,
          a.cscale(
            a.cmul(a.conj(row[u]!), target ? Y[i]![v]! : row[v]!),
            weights[i]!.n,
            weights[i]!.d,
          ),
        ),
      a.zero,
    );
  const augmented = Array.from({ length: rank }, (_, i) => [
    ...Array.from({ length: rank }, (_, j) => dot(i, j, false)),
    ...Array.from({ length: t }, (_, j) => dot(i, j, true)),
  ]);
  const nonzero = (v: GaussianRational) => v.re.n !== 0n || v.im.n !== 0n;
  const divide = (x: GaussianRational, y: GaussianRational) => {
    const norm = a.norm(y);
    if (norm.n <= 0n) throw new Error('Zero weighted Gram pivot');
    return a.cscale(a.cmul(x, a.conj(y)), norm.d, norm.n);
  };
  for (let j = 0; j < rank; j++) {
    const pvt = augmented.findIndex((row, i) => i >= j && nonzero(row[j]!));
    if (pvt < 0) throw new Error('Positive weighted verified source Gram singular');
    [augmented[pvt], augmented[j]] = [augmented[j]!, augmented[pvt]!];
    const v = augmented[j]![j]!;
    augmented[j] = augmented[j]!.map((x) => divide(x, v));
    for (let i = 0; i < rank; i++)
      if (i !== j) {
        const f = augmented[i]![j]!;
        augmented[i] = augmented[i]!.map((x, k) =>
          a.cadd(x, a.cscale(a.cmul(f, augmented[j]![k]!), -1n)),
        );
      }
  }
  const fits = Array.from({ length: t }, (_, j) => {
    const coef = Array<GaussianRational>(width).fill(a.zero);
    for (const [i, col] of basis.entries()) coef[col] = augmented[i]![rank + j]!;
    const predictions = A.map((row) =>
      row.reduce((s, v, k) => a.cadd(s, a.cmul(v, coef[k]!)), a.zero),
    );
    const errors = predictions.map((pred, i) => a.norm(a.cadd(pred, a.cscale(Y[i]![j]!, -1n))));
    const weighted = errors.reduce((s, v, i) => a.add(s, a.mul(v, weights[i]!)), zero),
      worst = errors.reduce((s, v) => (a.sub(s, v).n >= 0n ? s : v), zero);
    return {
      targetIndex: j,
      coefficients: coef.map(a.serialize),
      predictions: predictions.map(a.serialize),
      perWordSquaredErrors: errors.map(serializeSignedRational),
      minimumWeightedMSE: serializeSignedRational(weighted),
      fitWorstCaseSquaredError: serializeSignedRational(worst),
      withinDeclaredMSECap: a.sub(weighted, caps[j]!).n <= 0n,
    };
  });
  return {
    status: 'certified-weighted-common-affine-least-squares' as const,
    scope,
    certificate: {
      rankProof: proof,
      rankReplay,
      fits,
      requiredFitWork: work,
      allDeclaredMSECapsMet: fits.every((x) => x.withinDeclaredMSECap),
      physicalNetworkRealizabilityEstablished: false as const,
      quantumStateErrorBoundEstablished: false as const,
    },
  };
}
