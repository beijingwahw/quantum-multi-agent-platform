import { createHash } from 'node:crypto';
import { verifyFiniteFrohlichPolaronLlpOperatorRank } from '../../research/finite-frohlich-polaron-llp-operator-rank-replay.js';
import type {
  FiniteFrohlichOperatorResourceArtifactRequest,
  compileFiniteFrohlichOperatorResourceArtifact,
} from './finite-frohlich-operator-resource-artifact.js';
export type FiniteFrohlichOperatorResourceArtifactReport = ReturnType<
  typeof compileFiniteFrohlichOperatorResourceArtifact
>;
/** Independently tally each boundary-trimmed local tensor and check
 * declared cap decisions without invoking the resource compiler. */
export function verifyFiniteFrohlichOperatorResourceArtifact(
  input: FiniteFrohlichOperatorResourceArtifactRequest,
  claimed: FiniteFrohlichOperatorResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    [r.maximumVirtualBond, r.maximumSparseLocalEntries, r.maximumDenseOperatorScalarSlots].some(
      (x) => !Number.isSafeInteger(x) || x < 1,
    )
  )
    throw new RangeError('Invalid finite operator resource replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyFiniteFrohlichPolaronLlpOperatorRank(r.rankRequest, r.rankProof),
    mpo = r.rankRequest.denseRequest.mpoProof.certificate;
  if (!mpo || !v.certificate) return mismatch('operator rank proof withheld');
  const N = mpo.sites.length,
    D = mpo.virtualBondDimension,
    actualRanks = [1],
    exactRanks = [1];
  for (const cut of v.certificate.cuts) {
    actualRanks.push(D);
    exactRanks.push(Math.max(1, cut.exactOperatorSchmidtRank));
  }
  actualRanks.push(1);
  exactRanks.push(1);
  let concreteBoundaryTrimmedSparseEntries = 0,
    concreteDenseOperatorScalarSlots = 0,
    hypotheticalRankOptimalDenseOperatorScalarSlots = 0;
  for (const [i, site] of mpo.sites.entries()) {
    const local = site.occupationCutoff + 1;
    for (const e of site.entries) {
      if (i === 0 && e.from !== mpo.leftBoundary) continue;
      if (i === N - 1 && e.to !== mpo.rightBoundary) continue;
      concreteBoundaryTrimmedSparseEntries++;
    }
    concreteDenseOperatorScalarSlots += local * local * actualRanks[i]! * actualRanks[i + 1]!;
    hypotheticalRankOptimalDenseOperatorScalarSlots +=
      local * local * exactRanks[i]! * exactRanks[i + 1]!;
  }
  const actualMaximumBond = Math.max(...actualRanks),
    minimumExactMaximumBond = Math.max(...exactRanks),
    metrics = {
      actualMaximumBond,
      minimumExactMaximumBond,
      concreteBoundaryTrimmedSparseEntries,
      concreteDenseOperatorScalarSlots,
      hypotheticalRankOptimalDenseOperatorScalarSlots,
      actualRanks,
      exactRanks,
    };
  const decision =
    actualMaximumBond <= r.maximumVirtualBond &&
    concreteBoundaryTrimmedSparseEntries <= r.maximumSparseLocalEntries &&
    concreteDenseOperatorScalarSlots <= r.maximumDenseOperatorScalarSlots
      ? 'admit-concrete-audited-sparse-MPO'
      : minimumExactMaximumBond <= r.maximumVirtualBond &&
          hypotheticalRankOptimalDenseOperatorScalarSlots <= r.maximumDenseOperatorScalarSlots
        ? 'withhold-unmaterialized-exact-compression'
        : 'withhold-declared-operator-caps';
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, decision, metrics, v.certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-finite-Frohlich-operator-resource-artifact') ||
    !Object.is(p.scope, 'verified-finite-Frohlich-operator-resource-planning') ||
    JSON.stringify([
      c.decision,
      c.metrics,
      c.artifactDigest,
      c.independentRankReplay,
      c.exactCompressionMaterialized,
      c.stateMpsMemoryEstablished,
      c.physicalQpuResourceEstimateEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([decision, metrics, artifactDigest, v, false, false, false, false])
  )
    return mismatch('resource census, admission decision, scope or digest differs');
  return {
    status: 'verified-finite-Frohlich-operator-resource-artifact' as const,
    certificate: { decision, metrics, artifactDigest, hardwareExecuted: false as const },
  };
}
