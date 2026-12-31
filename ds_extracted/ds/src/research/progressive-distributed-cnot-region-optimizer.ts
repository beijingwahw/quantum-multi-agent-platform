import { createHash } from 'node:crypto';
import {
  synthesizeFiniteDistributedCnotRegion,
  type FiniteDistributedCnotRegionSynthesisRequest,
  type DistributedCnotGate,
} from './finite-distributed-cnot-region-synthesis.js';
import { verifyFiniteDistributedCnotRegionSynthesis } from './finite-distributed-cnot-region-synthesis-replay.js';
export interface ProgressiveDistributedCnotRegionOptimizerRequest extends FiniteDistributedCnotRegionSynthesisRequest {
  readonly maximumRegionGates: number;
  readonly maximumRegions: number;
  readonly maximumAggregateTransitionBudget: number;
}
type Interval = { start: number; end: number };
const partition = (start: number, end: number, L: number) =>
  Array.from({ length: Math.ceil((end - start) / L) }, (_, i) => ({
    start: start + i * L,
    end: Math.min(end, start + (i + 1) * L),
  }));
function windows(length: number, centers: number[], L: number) {
  const raw = centers
      .map((c) => ({
        start: Math.max(0, c - Math.floor(L / 2)),
        end: Math.min(length, c + Math.ceil(L / 2)),
      }))
      .filter((x) => x.start < x.end)
      .sort((a, b) => a.start - b.start || a.end - b.end),
    merged: Interval[] = [];
  for (const x of raw) {
    const last = merged.at(-1);
    if (last && x.start <= last.end) last.end = Math.max(last.end, x.end);
    else merged.push({ ...x });
  }
  return merged.flatMap((x) => partition(x.start, x.end, L));
}
/** Q-COORD-inspired finite contiguous CNOT rewrite heuristic: uniform
 * coverage, reconstructed current boundaries, remaining remote windows.
 * Only strict weighted cost improvements are committed, each with
 * independent exact local region semantics and bounded cost optimum. */
export function optimizeProgressiveDistributedCnotRegions(
  input: ProgressiveDistributedCnotRegionOptimizerRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-progressive-original-CNOT-uniform-boundary-remote-window-weighted-rewrite' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.qubitCount, 1, 256) ||
    r.placement.length !== r.qubitCount ||
    r.placement.some((x) => typeof x !== 'string' || !x.trim()) ||
    !safe(r.gates.length, 0, 4096) ||
    r.gates.some(
      (x) =>
        !safe(x.control, 0, r.qubitCount - 1) ||
        !safe(x.target, 0, r.qubitCount - 1) ||
        x.control === x.target,
    ) ||
    !safe(r.remoteGatePenalty, 0, 1000) ||
    !safe(r.maximumStates, 1, 65536) ||
    !safe(r.maximumTransitions, 1, 10000000) ||
    !safe(r.maximumRegionGates, 2, 128) ||
    !safe(r.maximumRegions, 1, 10000) ||
    !safe(r.maximumAggregateTransitionBudget, 1, 100000000)
  )
    throw new RangeError('Invalid progressive distributed CNOT optimizer declaration');
  const gateCost = (g: DistributedCnotGate) =>
      1 + (r.placement[g.control] === r.placement[g.target] ? 0 : r.remoteGatePenalty),
    cost = (c: readonly DistributedCnotGate[]) => c.reduce((s, g) => s + gateCost(g), 0),
    remote = (c: readonly DistributedCnotGate[]) =>
      c.filter((g) => r.placement[g.control] !== r.placement[g.target]).length,
    transform = (c: readonly DistributedCnotGate[]) => {
      const rows = Array.from({ length: r.qubitCount }, (_, i) => 1n << BigInt(i));
      for (const g of c) rows[g.target] = rows[g.target]! ^ rows[g.control]!;
      return rows.map(String);
    };
  let current = [...r.gates],
    used = 0,
    reserved = 0,
    cuts: number[] = [];
  const stages = [];
  const stageNames = ['uniform', 'current-boundary', 'remote-centered'] as const;
  for (const stage of stageNames) {
    const regions =
      stage === 'uniform'
        ? partition(0, current.length, r.maximumRegionGates)
        : stage === 'current-boundary'
          ? windows(
              current.length,
              cuts.filter((x) => x > 0 && x < current.length),
              r.maximumRegionGates,
            )
          : windows(
              current.length,
              current.flatMap((g, i) =>
                r.placement[g.control] !== r.placement[g.target] ? [i] : [],
              ),
              r.maximumRegionGates,
            );
    if (
      used + regions.length > r.maximumRegions ||
      reserved + regions.length * r.maximumTransitions > r.maximumAggregateTransitionBudget
    )
      return { status: 'progressive-CNOT-region-work-withheld' as const, scope, certificate: null };
    used += regions.length;
    reserved += regions.length * r.maximumTransitions;
    const before = current,
      beforeCost = cost(before),
      out: DistributedCnotGate[] = [],
      records = [];
    let cursor = 0;
    const nextCuts: number[] = [];
    for (const interval of regions) {
      out.push(...before.slice(cursor, interval.start));
      const original = before.slice(interval.start, interval.end),
        request = {
          qubitCount: r.qubitCount,
          placement: r.placement,
          gates: original,
          remoteGatePenalty: r.remoteGatePenalty,
          maximumStates: r.maximumStates,
          maximumTransitions: r.maximumTransitions,
        },
        proof = synthesizeFiniteDistributedCnotRegion(request),
        replay = verifyFiniteDistributedCnotRegionSynthesis(request, proof);
      if (proof.certificate && !replay.certificate)
        return {
          status: 'progressive-CNOT-original-region-replay-withheld' as const,
          scope,
          certificate: null,
        };
      const replacement =
          replay.certificate && replay.certificate.selectedCost < replay.certificate.originalCost
            ? replay.certificate.replacement
            : original,
        committed = cost(replacement) < cost(original);
      records.push({ interval, proof, replay, committed, appliedGates: [...replacement] });
      out.push(...replacement);
      cursor = interval.end;
      nextCuts.push(out.length);
    }
    out.push(...before.slice(cursor));
    current = out;
    if (stage === 'uniform') cuts = nextCuts.slice(0, -1);
    if (
      cost(current) > beforeCost ||
      JSON.stringify(transform(before)) !== JSON.stringify(transform(current))
    )
      throw new Error(
        'Progressive CNOT region rewrite violates original exact transform or weighted monotonicity',
      );
    stages.push({
      stage,
      beforeGateCount: before.length,
      afterGateCount: current.length,
      beforeCost,
      afterCost: cost(current),
      regions: records,
    });
  }
  const certificate = {
    stages,
    originalWeightedCost: cost(r.gates),
    finalWeightedCost: cost(current),
    originalRemoteGates: remote(r.gates),
    finalRemoteGates: remote(current),
    finalGates: current,
    finalLinearTransformRows: transform(current),
    visitedRegions: used,
    reservedTransitionBudget: reserved,
    allCommittedRegionsIndependentlyVerified: true as const,
    globalCircuitOptimumEstablished: false as const,
    physicalCommunicationCostEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-progressive-distributed-CNOT-region-rewrite' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
