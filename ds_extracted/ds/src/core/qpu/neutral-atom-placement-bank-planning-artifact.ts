import { createHash } from 'node:crypto';
import {
  optimizeNeutralAtomPlacementBank,
  type NeutralAtomPlacementBankRequest,
} from '../../research/neutral-atom-placement-bank.js';
import { verifyNeutralAtomPlacementBank } from '../../research/neutral-atom-placement-bank-replay.js';
export interface NeutralAtomPlacementBankPlanningArtifactRequest {
  readonly bank: Omit<NeutralAtomPlacementBankRequest, 'includeCandidateEvidence'>;
  readonly maxIndependentWork: number;
  readonly maximumExecutionTicks: number;
  readonly maximumLogLossUnits: string;
}
/** Independently replay every original placement candidate, then select
 * minimum declared loss among those that meet both resource caps. */
export function compileNeutralAtomPlacementBankPlanningArtifact(
  input: NeutralAtomPlacementBankPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-cap-constrained-finite-atom-placement-bank' as const;
  if (
    !Number.isSafeInteger(r.maximumExecutionTicks) ||
    r.maximumExecutionTicks < 0 ||
    typeof r.maximumLogLossUnits !== 'string' ||
    !/^(0|[1-9][0-9]{0,127})$/.test(r.maximumLogLossUnits) ||
    !Number.isSafeInteger(r.maxIndependentWork) ||
    r.maxIndependentWork < 1 ||
    r.maxIndependentWork > 20000000
  )
    throw new RangeError('Invalid finite placement bank planning caps');
  const request = { ...r.bank, includeCandidateEvidence: true },
    proof = optimizeNeutralAtomPlacementBank(request),
    replay = verifyNeutralAtomPlacementBank(request, proof, r.maxIndependentWork);
  if (!replay.valid || !proof.candidateEvidence)
    return {
      status: 'placement-bank-independent-proof-withheld' as const,
      scope,
      certificate: null,
    };
  let bestCost: bigint | null = null,
    bestIndex = -1;
  const rows = proof.candidateReports.map((row, i) => {
    const rejections = [];
    if (row.costUnits === null || row.ticks === null)
      rejections.push('fixed-placement-direct-transport-infeasible');
    else {
      const cost = BigInt(row.costUnits);
      if (BigInt(row.ticks) > BigInt(r.maximumExecutionTicks))
        rejections.push('execution-tick-cap');
      if (cost > BigInt(r.maximumLogLossUnits)) rejections.push('declared-log-loss-cap');
      if (rejections.length === 0 && (bestCost === null || cost < bestCost)) {
        bestCost = cost;
        bestIndex = i;
      }
    }
    return { id: row.id, logLossUnits: row.costUnits, minimumTicks: row.ticks, rejections };
  });
  const selected = bestIndex < 0 ? null : proof.candidateEvidence[bestIndex]!,
    selectedWorldline = selected?.result.worldline ?? null;
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proof, replay, rows, selected?.id ?? null, selectedWorldline]))
    .digest('hex');
  return {
    status: 'compiled-verified-cap-constrained-placement-bank' as const,
    scope,
    certificate: {
      admitted: selected !== null,
      selectedId: selected?.id ?? null,
      selectedWorldline,
      rows,
      proof,
      replay,
      artifactDigest,
      hardwareExecuted: false as const,
      globalPlacementOptimumProved: false as const,
    },
  };
}
