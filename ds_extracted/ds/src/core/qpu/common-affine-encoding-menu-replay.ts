import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyAffineEncodingWalshObstruction } from '../../research/affine-encoding-walsh-obstruction-replay.js';
import { verifyCommonAffineEncodingWeightedLeastSquares } from '../../research/common-affine-encoding-weighted-least-squares-replay.js';
import type {
  CommonAffineEncodingMenuRequest,
  selectCommonAffineEncodingMenu,
} from './common-affine-encoding-menu.js';
export type CommonAffineEncodingMenuReport = ReturnType<typeof selectCommonAffineEncodingMenu>;
export function verifyCommonAffineEncodingMenu(
  input: CommonAffineEncodingMenuRequest,
  claimed: CommonAffineEncodingMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    q = p.certificate,
    c = r.common,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!q) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      n = r.candidates.length;
    if (
      !safe(c.inputBits, 1, 8) ||
      !safe(n, 1, 64) ||
      q.proofs.length !== n ||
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
      n *
        (c.maxRankWork +
          c.maxIndependentRankWork +
          c.maxLeastSquaresWork +
          r.maximumWalshWorkPerCandidate +
          r.maximumIndependentWalshWorkPerCandidate +
          r.maximumIndependentFitWorkPerCandidate) >
        r.maximumAggregateDeclaredWork ||
      new Set(r.candidates.map((x) => x.id)).size !== n ||
      r.candidates.some(
        (x) =>
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          !safe(x.declaredPreparationTicks, 0, Number.MAX_SAFE_INTEGER),
      )
    )
      return mismatch('Original candidate population and aggregate caps invalid');
    const words = 2 ** c.inputBits,
      targetWidth = c.targets[0]?.length ?? 0;
    if (
      !safe(targetWidth, 1, 64) ||
      c.targets.length !== words ||
      c.targets.some((x) => x.length !== targetWidth) ||
      c.positiveWordWeights.length !== words ||
      c.maximumWeightedMSEByTarget.length !== targetWidth
    )
      return mismatch('Original common target and weight table incomplete');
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
      return mismatch('Original positive word weights or error caps invalid');
    c.targets.forEach((row) => {
      row.forEach(a.pc);
    });
    const rows = [];
    for (const [i, candidate] of r.candidates.entries()) {
      const proof = q.proofs[i]!,
        width = candidate.inputEncoding[0]?.length ?? 0;
      if (
        proof.id !== candidate.id ||
        candidate.inputEncoding.length !== words ||
        !safe(width, 1, 32) ||
        candidate.inputEncoding.some((row) => row.length !== width)
      )
        return mismatch('Original candidate full encoding identity or dimension differs');
      let rejection: string | null = null,
        weightedTargetFits: (typeof q.rows)[number]['weightedTargetFits'] = null;
      if (
        width > r.maximumFeatureCoordinates ||
        candidate.declaredPreparationTicks > r.maximumPreparationTicks
      ) {
        if (
          proof.sourceProof !== null ||
          proof.sourceReplay !== null ||
          proof.fitProof !== null ||
          proof.fitReplay !== null
        )
          return mismatch('Original preparation-cap rejection has unexpected proofs');
        rejection = 'declared-feature-or-preparation-cap';
      } else {
        if (!proof.sourceProof || !proof.sourceReplay)
          return mismatch('Original source degree proof missing');
        const source = verifyAffineEncodingWalshObstruction(
          {
            inputBits: c.inputBits,
            maximumEncodingDegree: r.maximumEncodingDegree,
            targets: candidate.inputEncoding,
            maxRationalBits: c.maxRationalBits,
            maxWork: r.maximumWalshWorkPerCandidate,
          },
          proof.sourceProof,
          r.maximumIndependentWalshWorkPerCandidate,
        );
        if (!source.certificate || JSON.stringify(source) !== JSON.stringify(proof.sourceReplay))
          return mismatch('Original candidate source degree replay differs');
        if (!source.certificate.exactTargetInDegreeClass) {
          if (proof.fitProof !== null || proof.fitReplay !== null)
            return mismatch('Original degree-inadmissible candidate has unexpected fit proof');
          rejection = 'declared-input-preparation-degree-exceeded';
        } else {
          if (!proof.fitProof || !proof.fitReplay)
            return mismatch('Original degree-admissible candidate lacks weighted fit evidence');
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
          const replay = verifyCommonAffineEncodingWeightedLeastSquares(
            fit,
            proof.fitProof,
            r.maximumIndependentFitWorkPerCandidate,
          );
          if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(proof.fitReplay))
            return mismatch('Original candidate weighted optimum proof differs');
          weightedTargetFits = replay.certificate.summaries;
          if (!replay.certificate.allDeclaredMSECapsMet)
            rejection = 'minimum-weighted-target-error-cap-violated';
        }
      }
      rows.push({
        id: candidate.id,
        featureCoordinates: width,
        declaredPreparationTicks: candidate.declaredPreparationTicks,
        admitted: rejection === null,
        rejection,
        weightedTargetFits,
      });
    }
    const selectedId =
      rows
        .map((row, i) => ({ row, i }))
        .filter((x) => x.row.admitted)
        .sort(
          (a, b) =>
            a.row.declaredPreparationTicks - b.row.declaredPreparationTicks ||
            a.row.featureCoordinates - b.row.featureCoordinates ||
            a.i - b.i,
        )[0]?.row.id ?? null;
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, rows, q.proofs, selectedId]))
      .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-common-affine-encoding-menu') ||
      !Object.is(p.scope, 'finite-declared-common-affine-preparation-degree-weighted-fit-menu') ||
      JSON.stringify([
        q.rows,
        q.selectedId,
        q.artifactDigest,
        q.physicalNetworkRealizabilityEstablished,
        q.quantumStateErrorBoundEstablished,
        q.hardwareExecuted,
      ]) !== JSON.stringify([rows, selectedId, artifactDigest, false, false, false])
    )
      return mismatch('Original weighted common encoding menu ranking or scope differs');
    return {
      status: 'verified-declared-common-affine-encoding-menu-replay' as const,
      certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
