import { createHash } from 'node:crypto';
import {
  certifyStagedBellServiceWindowCensus,
  type StagedBellServiceWindowCensusRequest,
} from '../../research/staged-bell-service-window-census.js';
import { verifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census-replay.js';
import {
  planProtectedBellPairBackfill,
  type ProtectedBellPairBackfillRequest,
} from '../../research/protected-bell-pair-backfill.js';
import { verifyProtectedBellPairBackfill } from '../../research/protected-bell-pair-backfill-replay.js';
export interface StagedBellProtectedPairPlanningArtifactRequest {
  readonly sources: readonly StagedBellServiceWindowCensusRequest[];
  readonly matching: Omit<ProtectedBellPairBackfillRequest, 'windows'>;
  readonly maximumAggregateSourceWork: number;
}
/** Bind the original complete independently replayed staged service
 * windows to one-use protected pair matching. These are declared windows
 * from source traces, not a prediction under changed consumption histories. */
export function compileStagedBellProtectedPairPlanningArtifact(
  input: StagedBellProtectedPairPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-original-staged-window-protected-Bell-pair-planning' as const;
  if (
    r.sources.length < 1 ||
    r.sources.length > 64 ||
    new Set(r.sources.map((s) => s.communicationQubit)).size !== r.sources.length ||
    !Number.isSafeInteger(r.maximumAggregateSourceWork) ||
    r.maximumAggregateSourceWork < 1 ||
    r.maximumAggregateSourceWork > 20000000 ||
    r.sources.some(
      (s) =>
        !Number.isSafeInteger(s.trace.maxWork) || s.trace.maxWork < 1 || s.trace.maxWork > 2000000,
    ) ||
    r.sources.reduce((sum, s) => sum + s.trace.maxWork, 0) > r.maximumAggregateSourceWork
  )
    throw new RangeError('Invalid staged source population or aggregate source cap');
  const proofs = [],
    windows: Array<ProtectedBellPairBackfillRequest['windows'][number]> = [],
    pairBindings = [];
  for (const source of r.sources) {
    const proof = certifyStagedBellServiceWindowCensus(source),
      replay = verifyStagedBellServiceWindowCensus(source, proof);
    if (!replay.certificate)
      return {
        status: 'staged-protected-pair-source-proof-withheld' as const,
        scope,
        certificate: null,
      };
    proofs.push({ channelId: source.communicationQubit, proof, replay });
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
  const request = { ...r.matching, windows },
    matchingProof = planProtectedBellPairBackfill(request),
    matchingReplay = verifyProtectedBellPairBackfill(request, matchingProof);
  if (!matchingReplay.certificate)
    return {
      status: 'staged-protected-pair-matching-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proofs, pairBindings, matchingProof, matchingReplay]))
    .digest('hex');
  return {
    status: 'compiled-verified-staged-protected-pair-planning' as const,
    scope,
    certificate: {
      sourceProofs: proofs,
      pairBindings,
      matchingProof,
      matchingReplay,
      protectedAssignments: matchingReplay.certificate.protectedAssignments,
      acceptedBackfillIds: matchingReplay.certificate.acceptedBackfillIds,
      artifactDigest,
      alternativeConsumeHistoriesEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
