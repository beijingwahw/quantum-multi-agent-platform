import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyCommonAffineEncodingSynthesis } from './common-affine-encoding-synthesis-replay.js';
import type {
  CommonAffineEncodingWeightedLeastSquaresRequest,
  fitCommonAffineEncodingWeightedLeastSquares,
} from './common-affine-encoding-weighted-least-squares.js';
export type CommonAffineEncodingWeightedLeastSquaresReport = ReturnType<
  typeof fitCommonAffineEncodingWeightedLeastSquares
>;
/** Verify the weighted normal-equation residual against every original
 * feature column, not the producer basis Gram elimination. Orthogonality
 * to the full affine span establishes global weighted least squares. */
export function verifyCommonAffineEncodingWeightedLeastSquares(
  input: CommonAffineEncodingWeightedLeastSquaresRequest,
  claimed: CommonAffineEncodingWeightedLeastSquaresReport,
  maxIndependentFitWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const m = r.model,
      n = m.wordCount,
      width = (m.inputEncoding[0]?.length ?? 0) + 1,
      t = m.targets[0]?.length ?? 0,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 256) ||
      !safe(width, 2, 33) ||
      !safe(t, 1, 64) ||
      r.positiveWordWeights.length !== n ||
      r.maximumWeightedMSEByTarget.length !== t ||
      !safe(r.maxIndependentRankWork, 1, 10000000) ||
      !safe(r.maxLeastSquaresWork, 1, 10000000) ||
      !safe(maxIndependentFitWork, 1, 10000000) ||
      c.fits.length !== t
    )
      return mismatch('Original weighted encoder manifest invalid');
    const rank = verifyCommonAffineEncodingSynthesis(m, c.rankProof, r.maxIndependentRankWork);
    if (!rank.certificate || JSON.stringify(rank) !== JSON.stringify(c.rankReplay))
      return mismatch('Original common affine rank independently withheld');
    const k = rank.certificate.sourceRank,
      work = n * k * (k + t) + k * k * (k + t + 4) + n * width * t * 4,
      independentWork = n * t * (2 * width + 8);
    if (work > r.maxLeastSquaresWork || work !== c.requiredFitWork)
      return mismatch('Original declared fit work differs');
    if (independentWork > maxIndependentFitWork)
      return { status: 'independent-weighted-fit-work-withheld' as const, certificate: null };
    const a = boundedComplexRational(m.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
    const weights = r.positiveWordWeights.map(f),
      caps = r.maximumWeightedMSEByTarget.map(f);
    if (
      weights.some((x) => x.n <= 0n) ||
      a.sub(weights.reduce(a.add, zero), one).n !== 0n ||
      caps.some((x) => x.n < 0n)
    )
      return mismatch('Original positive normalized word weights or error cap invalid');
    const A = m.inputEncoding.map((row) => [a.one, ...row.map(a.pc)]),
      Y = m.targets.map((row) => row.map(a.pc)),
      summaries = [];
    for (const [j, fit] of c.fits.entries()) {
      if (fit.targetIndex !== j || fit.coefficients.length !== width)
        return mismatch('Original fit coordinate or coefficient width differs');
      const coeff = fit.coefficients.map(a.pc),
        pred = A.map((row) => row.reduce((s, v, i) => a.cadd(s, a.cmul(v, coeff[i]!)), a.zero)),
        residual = pred.map((v, i) => a.cadd(v, a.cscale(Y[i]![j]!, -1n)));
      for (let col = 0; col < width; col++) {
        const dot = residual.reduce(
          (sum, e, i) =>
            a.cadd(sum, a.cscale(a.cmul(a.conj(A[i]![col]!), e), weights[i]!.n, weights[i]!.d)),
          a.zero,
        );
        if (dot.re.n !== 0n || dot.im.n !== 0n)
          return mismatch(
            'Original affine fit residual not orthogonal to the weighted source span',
          );
      }
      const errors = residual.map(a.norm),
        weighted = errors.reduce((sum, e, i) => a.add(sum, a.mul(weights[i]!, e)), zero),
        worst = errors.reduce((x, y) => (a.sub(x, y).n >= 0n ? x : y), zero),
        within = a.sub(weighted, caps[j]!).n <= 0n;
      if (
        JSON.stringify([
          fit.predictions,
          fit.perWordSquaredErrors,
          fit.minimumWeightedMSE,
          fit.fitWorstCaseSquaredError,
          fit.withinDeclaredMSECap,
        ]) !==
        JSON.stringify([
          pred.map(a.serialize),
          errors.map(serializeSignedRational),
          serializeSignedRational(weighted),
          serializeSignedRational(worst),
          within,
        ])
      )
        return mismatch('Original weighted optimum prediction or error evidence differs');
      summaries.push({
        targetIndex: j,
        minimumWeightedMSE: serializeSignedRational(weighted),
        withinDeclaredMSECap: within,
      });
    }
    const all = summaries.every((x) => x.withinDeclaredMSECap);
    if (
      !Object.is(p.status, 'certified-weighted-common-affine-least-squares') ||
      !Object.is(p.scope, 'finite-declared-positive-weighted-complex-field-affine-least-squares') ||
      !Object.is(c.allDeclaredMSECapsMet, all) ||
      !Object.is(c.physicalNetworkRealizabilityEstablished, false) ||
      !Object.is(c.quantumStateErrorBoundEstablished, false)
    )
      return mismatch('Original weighted fit summary or scope differs');
    return {
      status: 'verified-weighted-common-affine-least-squares' as const,
      certificate: {
        summaries,
        allDeclaredMSECapsMet: all,
        quantumStateErrorBoundEstablished: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
