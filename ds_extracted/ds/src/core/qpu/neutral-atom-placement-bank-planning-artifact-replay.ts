import { createHash } from 'node:crypto';
import { verifyNeutralAtomPlacementBank } from '../../research/neutral-atom-placement-bank-replay.js';
import type {
  NeutralAtomPlacementBankPlanningArtifactRequest,
  compileNeutralAtomPlacementBankPlanningArtifact,
} from './neutral-atom-placement-bank-planning-artifact.js';
export type NeutralAtomPlacementBankPlanningArtifactReport = ReturnType<
  typeof compileNeutralAtomPlacementBankPlanningArtifact
>;
export function verifyNeutralAtomPlacementBankPlanningArtifact(
  input: NeutralAtomPlacementBankPlanningArtifactRequest,
  claimed: NeutralAtomPlacementBankPlanningArtifactReport,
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
    !Number.isSafeInteger(r.maximumExecutionTicks) ||
    r.maximumExecutionTicks < 0 ||
    typeof r.maximumLogLossUnits !== 'string' ||
    !/^(0|[1-9][0-9]{0,127})$/.test(r.maximumLogLossUnits) ||
    !Number.isSafeInteger(r.maxIndependentWork) ||
    r.maxIndependentWork < 1 ||
    r.maxIndependentWork > 20000000
  )
    return mismatch('Invalid original placement bank planning caps');
  const replay = verifyNeutralAtomPlacementBank(
    { ...r.bank, includeCandidateEvidence: true },
    c.proof,
    r.maxIndependentWork,
  );
  if (!replay.valid || !c.proof.candidateEvidence)
    return mismatch(replay.error ?? 'Placement bank replay withheld');
  const rows = c.proof.candidateEvidence.map((x) => {
    const cost = x.result.proof?.totalLogLossUnits ?? null,
      ticks = x.result.minimumTicks;
    const rejections =
      cost === null || ticks === null
        ? ['fixed-placement-direct-transport-infeasible']
        : [
            ...(BigInt(ticks) > BigInt(r.maximumExecutionTicks) ? ['execution-tick-cap'] : []),
            ...(BigInt(cost) > BigInt(r.maximumLogLossUnits) ? ['declared-log-loss-cap'] : []),
          ];
    return { id: x.id, logLossUnits: cost, minimumTicks: ticks, rejections };
  });
  const eligible = rows.flatMap((row, index) =>
    row.rejections.length === 0 && row.logLossUnits !== null
      ? [{ index, cost: BigInt(row.logLossUnits) }]
      : [],
  );
  eligible.sort((a, b) => (a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : a.index - b.index));
  const selected = eligible.length === 0 ? null : c.proof.candidateEvidence[eligible[0]!.index]!,
    selectedWorldline = selected?.result.worldline ?? null;
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, c.proof, replay, rows, selected?.id ?? null, selectedWorldline]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-cap-constrained-placement-bank') ||
    !Object.is(p.scope, 'verified-cap-constrained-finite-atom-placement-bank') ||
    JSON.stringify([
      c.admitted,
      c.selectedId,
      c.selectedWorldline,
      c.rows,
      c.replay,
      c.artifactDigest,
      c.hardwareExecuted,
      c.globalPlacementOptimumProved,
    ]) !==
      JSON.stringify([
        selected !== null,
        selected?.id ?? null,
        selectedWorldline,
        rows,
        replay,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('Cap-constrained finite placement selection, scope or source digest differs');
  return {
    status: 'verified-cap-constrained-placement-bank' as const,
    certificate: {
      admitted: selected !== null,
      selectedId: selected?.id ?? null,
      rows,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
