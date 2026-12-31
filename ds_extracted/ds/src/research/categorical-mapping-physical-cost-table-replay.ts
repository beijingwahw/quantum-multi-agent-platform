import type {
  CategoricalMappingPhysicalCostTableRequest,
  CategoricalMappingPhysicalCostRow,
  compileCategoricalMappingPhysicalCostTable,
} from './categorical-mapping-physical-cost-table.js';
import { verifyBoundedMappingMerge } from './bounded-multi-mapping-replay.js';
export type CategoricalMappingPhysicalCostTableReport = ReturnType<
  typeof compileCategoricalMappingPhysicalCostTable
>;
/** Reconstruct every singleton predicted-layout problem and independently
 * verify all physical repair witnesses before reconstructing categorical
 * route costs. Missing or unreachable alternatives cannot be substituted. */
export function verifyCategoricalMappingPhysicalCostTable(
  input: CategoricalMappingPhysicalCostTableRequest,
  claimed: CategoricalMappingPhysicalCostTableReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !safe(r.qubits, 1, 7) ||
    !safe(r.outcomes.length, 2, 32) ||
    !safe(r.predictions.length, 1, 12) ||
    !safe(r.maximumReplayWorkPerPrediction, 1, 200000000) ||
    new Set(r.outcomes.map((x) => x.id)).size !== r.outcomes.length ||
    new Set(r.predictions.map((x) => x.id)).size !== r.predictions.length ||
    r.outcomes.some((x) => !x.id) ||
    r.predictions.some(
      (x) =>
        !x.id ||
        !safe(x.preparationCost, 0, 1000000) ||
        x.actualOutcomeContinuationCosts.length !== r.outcomes.length ||
        x.actualOutcomeContinuationCosts.some((v) => !safe(v, 0, 1000000)),
    )
  )
    throw new RangeError('Invalid bounded physical prediction cost replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate;
  if (
    !Object.is(c.hardwareExecuted, false) ||
    !Object.is(
      c.scope,
      'exact-small-graph-repair-and-declared-continuation-cost-not-device-execution',
    ) ||
    p.evidence.length !== r.predictions.length ||
    JSON.stringify(c.outcomeIds) !== JSON.stringify(r.outcomes.map((o) => o.id))
  )
    return mismatch('original prediction or outcome population differs');
  const rows: CategoricalMappingPhysicalCostRow[] = [],
    excluded: string[] = [];
  for (const [i, prediction] of r.predictions.entries()) {
    const e = p.evidence[i]!;
    if (e.id !== prediction.id) return mismatch('physical alternative order differs');
    const request = {
      qubits: r.qubits,
      edges: r.edges,
      incoming: r.outcomes.map((o) => ({ ...o, weight: 1 })),
      candidates: [{ id: prediction.id, layout: prediction.predictedLayout }],
      budget: 1,
    };
    const replay = verifyBoundedMappingMerge(request, e.proof, r.maximumReplayWorkPerPrediction);
    if (JSON.stringify(replay) !== JSON.stringify(e.replay))
      return mismatch('independent physical repair evidence differs');
    if (replay.status === 'verified-infeasible-bounded-mapping') {
      excluded.push(prediction.id);
      continue;
    }
    if (
      replay.status !== 'verified-optimal-bounded-mapping' ||
      e.proof.status !== 'optimal-in-declared-candidates'
    )
      return mismatch('independent complete physical alternative proof withheld');
    const actualOutcomeCosts = e.proof.repairs.map(
      (x, j) =>
        prediction.preparationCost + x.swaps.length + prediction.actualOutcomeContinuationCosts[j]!,
    );
    if (actualOutcomeCosts.some((x) => !safe(x, 0, 1000000)))
      return mismatch('computed physical costs exceed categorical cap');
    const repairs = e.proof.repairs.map((x) => ({
      outcomeId: x.incomingId,
      swaps: x.swaps.map((_, j) => x.swaps[x.swaps.length - 1 - j]!),
    }));
    rows.push({ id: prediction.id, actualOutcomeCosts, repairs });
  }
  if (
    p.status !==
      (rows.length
        ? 'verified-physical-mapping-cost-table'
        : 'no-complete-physical-prediction-alternative') ||
    JSON.stringify(c.rows) !== JSON.stringify(rows) ||
    JSON.stringify(c.excludedPredictionIds) !== JSON.stringify(excluded)
  )
    return mismatch('compiled physical prediction cost table or exclusions differ');
  return {
    status: 'verified-categorical-mapping-physical-cost-table-replay' as const,
    certificate: {
      outcomeIds: c.outcomeIds,
      rows,
      excludedPredictionIds: excluded,
      hardwareExecuted: false as const,
    },
  };
}
