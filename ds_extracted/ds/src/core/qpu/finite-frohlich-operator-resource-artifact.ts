import { createHash } from 'node:crypto';
import type { FiniteFrohlichPolaronLlpOperatorRankRequest } from '../../research/finite-frohlich-polaron-llp-operator-rank.js';
import {
  verifyFiniteFrohlichPolaronLlpOperatorRank,
  type FiniteFrohlichPolaronLlpOperatorRankReport,
} from '../../research/finite-frohlich-polaron-llp-operator-rank-replay.js';
export interface FiniteFrohlichOperatorResourceArtifactRequest {
  readonly rankRequest: FiniteFrohlichPolaronLlpOperatorRankRequest;
  readonly rankProof: FiniteFrohlichPolaronLlpOperatorRankReport;
  readonly maximumVirtualBond: number;
  readonly maximumSparseLocalEntries: number;
  readonly maximumDenseOperatorScalarSlots: number;
}
/** Planning-only artifact distinguishes a concrete sparse operator from
 * hypothetical exact rank compression. A passing theoretical rank is
 * never mistaken for a materialized compressed operator. */
export function compileFiniteFrohlichOperatorResourceArtifact(
  input: FiniteFrohlichOperatorResourceArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-Frohlich-operator-resource-planning' as const;
  if (
    [r.maximumVirtualBond, r.maximumSparseLocalEntries, r.maximumDenseOperatorScalarSlots].some(
      (x) => !Number.isSafeInteger(x) || x < 1,
    )
  )
    throw new RangeError('Invalid finite operator resource cap');
  const v = verifyFiniteFrohlichPolaronLlpOperatorRank(r.rankRequest, r.rankProof),
    mpo = r.rankRequest.denseRequest.mpoProof.certificate;
  if (!v.certificate || !mpo)
    return {
      status: 'Frohlich-operator-resource-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const localSizes = r.rankRequest.denseRequest.mpoRequest.localOccupationCutoffs.map((x) => x + 1),
    exactRanks = [1, ...v.certificate.cuts.map((x) => Math.max(1, x.exactOperatorSchmidtRank)), 1],
    actualRanks = [1, ...v.certificate.cuts.map(() => mpo.virtualBondDimension), 1],
    denseSlots = (ranks: readonly number[]) =>
      localSizes.reduce((a, n, i) => a + n * n * ranks[i]! * ranks[i + 1]!, 0),
    sparseEntries = mpo.sites.reduce(
      (s, site) =>
        s +
        site.entries.filter(
          (e) =>
            (site.site !== 0 || e.from === mpo.leftBoundary) &&
            (site.site !== mpo.sites.length - 1 || e.to === mpo.rightBoundary),
        ).length,
      0,
    ),
    actualMaximumBond = actualRanks.reduce((a, b) => Math.max(a, b), 1),
    minimumExactMaximumBond = exactRanks.reduce((a, b) => Math.max(a, b), 1),
    actualDenseSlots = denseSlots(actualRanks),
    hypotheticalDenseSlots = denseSlots(exactRanks),
    concreteFits =
      actualMaximumBond <= r.maximumVirtualBond &&
      sparseEntries <= r.maximumSparseLocalEntries &&
      actualDenseSlots <= r.maximumDenseOperatorScalarSlots,
    theoreticalFits =
      minimumExactMaximumBond <= r.maximumVirtualBond &&
      hypotheticalDenseSlots <= r.maximumDenseOperatorScalarSlots,
    decision = concreteFits
      ? ('admit-concrete-audited-sparse-MPO' as const)
      : theoreticalFits
        ? ('withhold-unmaterialized-exact-compression' as const)
        : ('withhold-declared-operator-caps' as const),
    metrics = {
      actualMaximumBond,
      minimumExactMaximumBond,
      concreteBoundaryTrimmedSparseEntries: sparseEntries,
      concreteDenseOperatorScalarSlots: actualDenseSlots,
      hypotheticalRankOptimalDenseOperatorScalarSlots: hypotheticalDenseSlots,
      actualRanks,
      exactRanks,
    };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, decision, metrics, v.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-finite-Frohlich-operator-resource-artifact' as const,
    scope,
    certificate: {
      decision,
      metrics,
      artifactDigest,
      independentRankReplay: v,
      exactCompressionMaterialized: false as const,
      stateMpsMemoryEstablished: false as const,
      physicalQpuResourceEstimateEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
