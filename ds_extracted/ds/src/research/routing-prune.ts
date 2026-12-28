/**
 * Opt-in, budgeted routing-aware Pauli-rotation pruning proposal. A route
 * failure-rate model ranks candidates; an independent omission bound limits
 * the proposed ideal-circuit change. It does not mutate a compiler circuit,
 * prove hardware fidelity improvement, or certify actual saved routing gates.
 */
import { compareQuantumProvenance, validateQuantumProvenance } from './quantum-provenance.js';
import type { QuantumProvenanceRecord } from './quantum-provenance.js';

export interface RoutingPruneCandidate {
  readonly gateId: string;
  readonly kind: 'pauli-rotation' | 'controlled-pauli-rotation';
  /** Declared rotation angle as executed, not silently reduced modulo 2π. */
  readonly angleRadians: number;
  /** Distinct attributable route operation IDs in the same compiler artifact. */
  readonly routeOperationIds: readonly string[];
  readonly perRouteOperationFaultProbability: number;
  readonly provenance: QuantumProvenanceRecord;
}

export interface RoutingPruneEntry {
  readonly gateId: string;
  readonly modeledRouteFaultProbability: number;
  readonly worstCaseOmissionInfidelity: number;
  readonly omissionTvUpperBound: number;
  readonly declaredRouteOperations: number;
  readonly selected: boolean;
  readonly reason: 'selected' | 'heuristic-no-benefit' | 'omission-budget';
}

export interface RoutingPrunePlan {
  readonly selectedGateIds: readonly string[];
  readonly declaredRouteOperationsSaved: number;
  /** Analytic bound conditional on the declared rotation semantics. */
  readonly omissionTvUpperBound: number;
  readonly entries: readonly RoutingPruneEntry[];
  readonly provenance: QuantumProvenanceRecord;
}

function textId(value: unknown): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new RangeError('gate and route operation IDs must be nonempty strings');
  }
}

function validKind(value: unknown): void {
  if (value !== 'pauli-rotation' && value !== 'controlled-pauli-rotation') {
    throw new Error('unsupported pruning gate semantics');
  }
}

function probability(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError('pruning probability and budget must be in [0, 1]');
  }
}

/** Next representable positive double, including subnormal values. */
function nextUp(value: number): number {
  if (value === 0) return Number.MIN_VALUE;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, value);
  bits.setBigUint64(0, bits.getBigUint64(0) + 1n);
  return bits.getFloat64(0);
}

/** For |θ|≤π the state trace distance of omitting this rotation is ≤
 * sin(|θ|/2) ≤ |θ|/2; measurement TV is no larger. Use the simple linear
 * bound (upward-rounded), capped at one, to avoid under-budgeting rounding.
 */
function omissionBound(angle: number): number {
  return angle === 0 ? 0 : Math.min(1, nextUp(Math.abs(angle) / 2));
}

function addBound(a: number, b: number): number {
  if (a === 0 || b === 0) return a + b;
  return Math.min(1, nextUp(a + b));
}

/** Independent Bernoulli routing-fault model, not actual fidelity loss. */
function modeledRouteFault(count: number, p: number): number {
  if (count === 0 || p === 0) return 0;
  if (p === 1) return 1;
  return -Math.expm1(count * Math.log1p(-p));
}

interface Scored {
  readonly entry: Omit<RoutingPruneEntry, 'selected' | 'reason'>;
  readonly benefit: boolean;
  readonly priority: number;
}

/** Greedy proposal. Same-artifact route IDs must be pairwise disjoint so
 * nominal resource savings cannot be double counted. The cumulative trace
 * distance follows a telescoping/hybrid argument for intervening channels.
 * A score is only a heuristic; this is not global knapsack optimality.
 */
export function planRoutingAwarePruning(
  provenance: QuantumProvenanceRecord,
  candidates: readonly RoutingPruneCandidate[],
  maxOmissionTv: number,
): RoutingPrunePlan {
  validateQuantumProvenance(provenance);
  if (!provenance.executionId) throw new Error('pruning requires a compiler artifact execution ID');
  probability(maxOmissionTv);
  const gateIds = new Set<string>();
  const routeIds = new Set<string>();
  const scored: Scored[] = candidates.map((candidate) => {
    textId(candidate.gateId);
    if (gateIds.has(candidate.gateId)) throw new Error('duplicate pruning gate ID');
    gateIds.add(candidate.gateId);
    validKind(candidate.kind);
    if (!Number.isFinite(candidate.angleRadians) || Math.abs(candidate.angleRadians) > Math.PI) {
      throw new RangeError('pruning requires an as-executed angle in [-π, π]');
    }
    const comparison = compareQuantumProvenance(provenance, candidate.provenance);
    if (
      !comparison.comparable ||
      provenance.compilerName !== candidate.provenance.compilerName ||
      provenance.compilerVersion !== candidate.provenance.compilerVersion ||
      provenance.executionId !== candidate.provenance.executionId
    ) {
      throw new Error('pruning candidate provenance must match the same compiler artifact');
    }
    probability(candidate.perRouteOperationFaultProbability);
    for (const id of candidate.routeOperationIds) {
      textId(id);
      if (routeIds.has(id)) throw new Error('overlapping route operation attribution');
      routeIds.add(id);
    }
    const declaredRouteOperations = candidate.routeOperationIds.length;
    const route = modeledRouteFault(
      declaredRouteOperations,
      candidate.perRouteOperationFaultProbability,
    );
    const omissionInfidelity = Math.sin(Math.abs(candidate.angleRadians) / 2) ** 2;
    const tv = omissionBound(candidate.angleRadians);
    return {
      entry: {
        gateId: candidate.gateId,
        modeledRouteFaultProbability: route,
        worstCaseOmissionInfidelity: omissionInfidelity,
        omissionTvUpperBound: tv,
        declaredRouteOperations,
      },
      benefit: declaredRouteOperations > 0 && route > omissionInfidelity,
      priority: tv === 0 ? Infinity : declaredRouteOperations / tv,
    };
  });
  scored.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority > b.priority ? -1 : 1;
    return a.entry.gateId < b.entry.gateId ? -1 : a.entry.gateId > b.entry.gateId ? 1 : 0;
  });
  const entries: RoutingPruneEntry[] = [];
  const selected: string[] = [];
  let used = 0;
  let saved = 0;
  for (const candidate of scored) {
    const entry = candidate.entry;
    const proposed = addBound(used, entry.omissionTvUpperBound);
    const reason: RoutingPruneEntry['reason'] = !candidate.benefit
      ? 'heuristic-no-benefit'
      : proposed > maxOmissionTv
        ? 'omission-budget'
        : 'selected';
    if (reason === 'selected') {
      used = proposed;
      saved += entry.declaredRouteOperations;
      selected.push(entry.gateId);
    }
    entries.push({ ...entry, selected: reason === 'selected', reason });
  }
  return {
    selectedGateIds: selected,
    declaredRouteOperationsSaved: saved,
    omissionTvUpperBound: used,
    entries,
    provenance: { ...provenance },
  };
}
