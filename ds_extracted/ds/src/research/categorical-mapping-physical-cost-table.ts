import {
  optimizeBoundedMappingMerge,
  type BoundedMappingRequest,
} from './bounded-multi-mapping.js';
import {
  verifyBoundedMappingMerge,
  type BoundedMappingMergeReport,
} from './bounded-multi-mapping-replay.js';
export interface CategoricalMappingPhysicalCostTableRequest {
  readonly qubits: number;
  readonly edges: BoundedMappingRequest['edges'];
  readonly outcomes: ReadonlyArray<{ readonly id: string; readonly layout: readonly number[] }>;
  readonly predictions: ReadonlyArray<{
    readonly id: string;
    readonly predictedLayout: readonly number[];
    readonly preparationCost: number;
    readonly actualOutcomeContinuationCosts: readonly number[];
  }>;
  readonly maximumReplayWorkPerPrediction: number;
}
export interface CategoricalMappingPhysicalCostRow {
  readonly id: string;
  readonly actualOutcomeCosts: readonly number[];
  readonly repairs: ReadonlyArray<{
    readonly outcomeId: string;
    readonly swaps: ReadonlyArray<readonly [number, number]>;
  }>;
}
export interface CategoricalMappingPhysicalCostEvidence {
  readonly id: string;
  readonly proof: BoundedMappingMergeReport;
  readonly replay: ReturnType<typeof verifyBoundedMappingMerge>;
}
/** Compute exact predicted-to-actual layout repairs on the declared graph;
 * continuation/preparation costs are separately declared and never inferred
 * from repair counts. An unreachable outcome disqualifies a prediction. */
export function compileCategoricalMappingPhysicalCostTable(
  input: CategoricalMappingPhysicalCostTableRequest,
) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.qubits, 1, 7) ||
    !safe(r.outcomes.length, 2, 32) ||
    !safe(r.predictions.length, 1, 12) ||
    !safe(r.maximumReplayWorkPerPrediction, 1, 200000000) ||
    new Set(r.outcomes.map((x) => x.id)).size !== r.outcomes.length ||
    new Set(r.predictions.map((x) => x.id)).size !== r.predictions.length ||
    r.outcomes.some((x) => !x.id) ||
    r.predictions.some(
      (p) =>
        !p.id ||
        !safe(p.preparationCost, 0, 1000000) ||
        p.actualOutcomeContinuationCosts.length !== r.outcomes.length ||
        p.actualOutcomeContinuationCosts.some((x) => !safe(x, 0, 1000000)),
    )
  )
    throw new RangeError('Invalid bounded physical prediction cost table');
  const evidence: CategoricalMappingPhysicalCostEvidence[] = [],
    rows: CategoricalMappingPhysicalCostRow[] = [];
  for (const p of r.predictions) {
    const request = {
      qubits: r.qubits,
      edges: r.edges,
      incoming: r.outcomes.map((o) => ({ ...o, weight: 1 })),
      candidates: [{ id: p.id, layout: p.predictedLayout }],
      budget: 1,
    };
    const proof = optimizeBoundedMappingMerge(request),
      replay = verifyBoundedMappingMerge(request, proof, r.maximumReplayWorkPerPrediction);
    evidence.push({ id: p.id, proof, replay });
    if (replay.status === 'verified-infeasible-bounded-mapping') continue;
    if (
      replay.status !== 'verified-optimal-bounded-mapping' ||
      proof.status !== 'optimal-in-declared-candidates'
    )
      return {
        status: 'physical-mapping-cost-table-withheld' as const,
        evidence,
        certificate: null,
      };
    const costs = proof.repairs.map(
      (repair, i) => p.preparationCost + repair.swaps.length + p.actualOutcomeContinuationCosts[i]!,
    );
    if (costs.some((x) => !safe(x, 0, 1000000)))
      throw new RangeError('Physical prediction cost exceeds categorical cost cap');
    rows.push({
      id: p.id,
      actualOutcomeCosts: costs,
      repairs: proof.repairs.map((repair) => ({
        outcomeId: repair.incomingId,
        swaps: [...repair.swaps].reverse(),
      })),
    });
  }
  return {
    status: rows.length
      ? ('verified-physical-mapping-cost-table' as const)
      : ('no-complete-physical-prediction-alternative' as const),
    evidence,
    certificate: {
      outcomeIds: r.outcomes.map((o) => o.id),
      rows,
      excludedPredictionIds: r.predictions
        .filter((p) => !rows.some((x) => x.id === p.id))
        .map((p) => p.id),
      hardwareExecuted: false as const,
      scope:
        'exact-small-graph-repair-and-declared-continuation-cost-not-device-execution' as const,
    },
  };
}
