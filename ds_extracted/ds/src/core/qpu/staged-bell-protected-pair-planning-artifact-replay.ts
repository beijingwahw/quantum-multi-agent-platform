import { createHash } from 'node:crypto';
import { verifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census-replay.js';
import { verifyProtectedBellPairBackfill } from '../../research/protected-bell-pair-backfill-replay.js';
import type { ProtectedBellPairBackfillRequest } from '../../research/protected-bell-pair-backfill.js';
import type {
  StagedBellProtectedPairPlanningArtifactRequest,
  compileStagedBellProtectedPairPlanningArtifact,
} from './staged-bell-protected-pair-planning-artifact.js';
export type StagedBellProtectedPairPlanningArtifactReport = ReturnType<
  typeof compileStagedBellProtectedPairPlanningArtifact
>;
export function verifyStagedBellProtectedPairPlanningArtifact(
  input: StagedBellProtectedPairPlanningArtifactRequest,
  claimed: StagedBellProtectedPairPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  if (
    r.sources.length < 1 ||
    r.sources.length > 64 ||
    c.sourceProofs.length !== r.sources.length ||
    new Set(r.sources.map((x) => x.communicationQubit)).size !== r.sources.length ||
    !Number.isSafeInteger(r.maximumAggregateSourceWork) ||
    r.maximumAggregateSourceWork < 1 ||
    r.maximumAggregateSourceWork > 20000000 ||
    r.sources.some(
      (x) =>
        !Number.isSafeInteger(x.trace.maxWork) || x.trace.maxWork < 1 || x.trace.maxWork > 2000000,
    ) ||
    r.sources.reduce((s, x) => s + x.trace.maxWork, 0) > r.maximumAggregateSourceWork
  )
    return mismatch('Original staged source population or aggregate cap differs');
  const windows: Array<ProtectedBellPairBackfillRequest['windows'][number]> = [],
    pairBindings = [];
  for (let i = 0; i < r.sources.length; i++) {
    const source = r.sources[i]!,
      actual = c.sourceProofs[i]!;
    if (actual.channelId !== source.communicationQubit)
      return mismatch('Original staged source channel differs');
    const replay = verifyStagedBellServiceWindowCensus(source, actual.proof);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(actual.replay))
      return mismatch('Independent original service window proof differs');
    for (const w of replay.certificate.windows) {
      const pairId = JSON.stringify([w.communicationQubit, w.id]);
      windows.push({
        id: pairId,
        channelId: w.communicationQubit,
        availableAt: w.availableAt,
        expiresAt: w.expiresAt,
      });
      pairBindings.push({ pairId, channelId: w.communicationQubit, sourcePairId: w.id });
    }
  }
  const matchingReplay = verifyProtectedBellPairBackfill(
    { ...r.matching, windows },
    c.matchingProof,
  );
  if (!matchingReplay.certificate)
    return mismatch('Independent original protected pair matching proof withheld');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, c.sourceProofs, pairBindings, c.matchingProof, matchingReplay]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-staged-protected-pair-planning') ||
    !Object.is(p.scope, 'verified-original-staged-window-protected-Bell-pair-planning') ||
    JSON.stringify([
      c.pairBindings,
      c.matchingReplay,
      c.protectedAssignments,
      c.acceptedBackfillIds,
      c.artifactDigest,
      c.alternativeConsumeHistoriesEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        pairBindings,
        matchingReplay,
        matchingReplay.certificate.protectedAssignments,
        matchingReplay.certificate.acceptedBackfillIds,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('Original staged pair identity/matching or source scope differs');
  return {
    status: 'verified-staged-protected-pair-planning' as const,
    certificate: {
      protectedAssignments: matchingReplay.certificate.protectedAssignments,
      acceptedBackfillIds: matchingReplay.certificate.acceptedBackfillIds,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
