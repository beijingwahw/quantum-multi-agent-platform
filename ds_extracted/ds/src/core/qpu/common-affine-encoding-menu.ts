import { createHash } from 'node:crypto';
import { certifyAffineEncodingWalshObstruction } from '../../research/affine-encoding-walsh-obstruction.js';
import { verifyAffineEncodingWalshObstruction } from '../../research/affine-encoding-walsh-obstruction-replay.js';
import {
  fitCommonAffineEncodingWeightedLeastSquares,
  type CommonAffineEncodingWeightedLeastSquaresRequest,
} from '../../research/common-affine-encoding-weighted-least-squares.js';
import { verifyCommonAffineEncodingWeightedLeastSquares } from '../../research/common-affine-encoding-weighted-least-squares-replay.js';
import {
  boundedComplexRational,
  type GaussianRationalInput,
} from '../../research/bounded-complex-rational.js';
export interface CommonAffineEncodingMenuRequest {
  readonly common: Omit<CommonAffineEncodingWeightedLeastSquaresRequest, 'model'> & {
    readonly targets: ReadonlyArray<readonly GaussianRationalInput[]>;
    readonly inputBits: number;
    readonly maxRationalBits: number;
    readonly maxRankWork: number;
  };
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly inputEncoding: ReadonlyArray<readonly GaussianRationalInput[]>;
    readonly declaredPreparationTicks: number;
  }>;
  readonly maximumFeatureCoordinates: number;
  readonly maximumEncodingDegree: number;
  readonly maximumPreparationTicks: number;
  readonly maximumWalshWorkPerCandidate: number;
  readonly maximumIndependentWalshWorkPerCandidate: number;
  readonly maximumIndependentFitWorkPerCandidate: number;
  readonly maximumAggregateDeclaredWork: number;
}
/** Select a finite actual common feature encoding under declared input
 * preparation degree, feature-coordinate count, preparation ticks and
 * positive-weighted target error caps. Every eligible candidate receives
 * an independent source degree and weighted optimum proof. */
export function selectCommonAffineEncodingMenu(input: CommonAffineEncodingMenuRequest) {
  const r = structuredClone(input),
    c = r.common,
    scope = 'finite-declared-common-affine-preparation-degree-weighted-fit-menu' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    count = r.candidates.length;
  if (
    !safe(c.inputBits, 1, 8) ||
    !safe(count, 1, 64) ||
    !safe(r.maximumFeatureCoordinates, 1, 32) ||
    !safe(r.maximumEncodingDegree, 0, c.inputBits) ||
    !safe(r.maximumPreparationTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(c.maxRankWork, 1, 10000000) ||
    !safe(c.maxIndependentRankWork, 1, 10000000) ||
    !safe(c.maxLeastSquaresWork, 1, 10000000) ||
    !safe(r.maximumWalshWorkPerCandidate, 1, 10000000) ||
    !safe(r.maximumIndependentWalshWorkPerCandidate, 1, 100000000) ||
    !safe(r.maximumIndependentFitWorkPerCandidate, 1, 10000000) ||
    !safe(r.maximumAggregateDeclaredWork, 1, 10000000000) ||
    count *
      (c.maxRankWork +
        c.maxIndependentRankWork +
        c.maxLeastSquaresWork +
        r.maximumWalshWorkPerCandidate +
        r.maximumIndependentWalshWorkPerCandidate +
        r.maximumIndependentFitWorkPerCandidate) >
      r.maximumAggregateDeclaredWork ||
    new Set(r.candidates.map((x) => x.id)).size !== count ||
    r.candidates.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        !safe(x.declaredPreparationTicks, 0, Number.MAX_SAFE_INTEGER),
    )
  )
    throw new RangeError('Invalid full common affine encoding candidate work or preparation caps');
  const words = 2 ** c.inputBits,
    proofs = [],
    rows = [],
    targetWidth = c.targets[0]?.length ?? 0;
  if (
    !safe(targetWidth, 1, 64) ||
    c.targets.length !== words ||
    c.targets.some((x) => x.length !== targetWidth) ||
    c.positiveWordWeights.length !== words ||
    c.maximumWeightedMSEByTarget.length !== targetWidth
  )
    throw new RangeError('Incomplete original common target and weight manifest');
  const a = boundedComplexRational(c.maxRationalBits),
    fraction = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const weights = c.positiveWordWeights.map(fraction),
    caps = c.maximumWeightedMSEByTarget.map(fraction);
  if (
    weights.some((x) => x.n <= 0n) ||
    a.sub(weights.reduce(a.add, a.f(0n)), a.f(1n)).n !== 0n ||
    caps.some((x) => x.n < 0n)
  )
    throw new RangeError('Original common positive weights or caps invalid');
  c.targets.forEach((row) => {
    row.forEach(a.pc);
  });

  let selectedId: string | null = null,
    bestTicks = Infinity,
    bestFeatures = Infinity;
  for (const candidate of r.candidates) {
    const width = candidate.inputEncoding[0]?.length ?? 0;
    if (
      candidate.inputEncoding.length !== words ||
      !safe(width, 1, 32) ||
      candidate.inputEncoding.some((row) => row.length !== width)
    )
      throw new RangeError('Incomplete original candidate input word encoding');
    let rejection: string | null = null;
    let sourceProof: ReturnType<typeof certifyAffineEncodingWalshObstruction> | null = null,
      sourceReplay: ReturnType<typeof verifyAffineEncodingWalshObstruction> | null = null,
      fitProof: ReturnType<typeof fitCommonAffineEncodingWeightedLeastSquares> | null = null,
      fitReplay: ReturnType<typeof verifyCommonAffineEncodingWeightedLeastSquares> | null = null;
    if (
      width > r.maximumFeatureCoordinates ||
      candidate.declaredPreparationTicks > r.maximumPreparationTicks
    )
      rejection = 'declared-feature-or-preparation-cap';
    else {
      const source = {
        inputBits: c.inputBits,
        maximumEncodingDegree: r.maximumEncodingDegree,
        targets: candidate.inputEncoding,
        maxRationalBits: c.maxRationalBits,
        maxWork: r.maximumWalshWorkPerCandidate,
      };
      sourceProof = certifyAffineEncodingWalshObstruction(source);
      sourceReplay = verifyAffineEncodingWalshObstruction(
        source,
        sourceProof,
        r.maximumIndependentWalshWorkPerCandidate,
      );
      if (!sourceReplay.certificate)
        return {
          status: 'common-affine-menu-source-proof-withheld' as const,
          scope,
          certificate: null,
        };
      if (!sourceReplay.certificate.exactTargetInDegreeClass)
        rejection = 'declared-input-preparation-degree-exceeded';
      else {
        const fit = {
          model: {
            wordCount: words,
            inputEncoding: candidate.inputEncoding,
            targets: c.targets,
            maxRationalBits: c.maxRationalBits,
            maxWork: c.maxRankWork,
          },
          positiveWordWeights: c.positiveWordWeights,
          maximumWeightedMSEByTarget: c.maximumWeightedMSEByTarget,
          maxIndependentRankWork: c.maxIndependentRankWork,
          maxLeastSquaresWork: c.maxLeastSquaresWork,
        };
        fitProof = fitCommonAffineEncodingWeightedLeastSquares(fit);
        fitReplay = verifyCommonAffineEncodingWeightedLeastSquares(
          fit,
          fitProof,
          r.maximumIndependentFitWorkPerCandidate,
        );
        if (!fitReplay.certificate)
          return {
            status: 'common-affine-menu-weighted-fit-proof-withheld' as const,
            scope,
            certificate: null,
          };
        if (!fitReplay.certificate.allDeclaredMSECapsMet)
          rejection = 'minimum-weighted-target-error-cap-violated';
      }
    }
    const admitted = rejection === null;
    rows.push({
      id: candidate.id,
      featureCoordinates: width,
      declaredPreparationTicks: candidate.declaredPreparationTicks,
      admitted,
      rejection,
      weightedTargetFits: fitReplay?.certificate.summaries ?? null,
    });
    proofs.push({ id: candidate.id, sourceProof, sourceReplay, fitProof, fitReplay });
    if (
      admitted &&
      (candidate.declaredPreparationTicks < bestTicks ||
        (candidate.declaredPreparationTicks === bestTicks && width < bestFeatures))
    ) {
      selectedId = candidate.id;
      bestTicks = candidate.declaredPreparationTicks;
      bestFeatures = width;
    }
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, rows, proofs, selectedId]))
    .digest('hex');
  return {
    status: 'verified-declared-common-affine-encoding-menu' as const,
    scope,
    certificate: {
      rows,
      proofs,
      selectedId,
      artifactDigest,
      physicalNetworkRealizabilityEstablished: false as const,
      quantumStateErrorBoundEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
