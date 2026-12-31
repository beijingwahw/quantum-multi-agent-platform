import { createHash } from 'node:crypto';
import {
  synthesizeFiniteDistributedCnotRegion,
  type DistributedCnotGate,
} from './finite-distributed-cnot-region-synthesis.js';
import { verifyFiniteDistributedCnotRegionSynthesis } from './finite-distributed-cnot-region-synthesis-replay.js';
import type {
  ProgressiveDistributedCnotRegionOptimizerRequest,
  optimizeProgressiveDistributedCnotRegions,
} from './progressive-distributed-cnot-region-optimizer.js';
export type ProgressiveDistributedCnotRegionOptimizerReport = ReturnType<
  typeof optimizeProgressiveDistributedCnotRegions
>;
/** Independently reconstruct current-window populations with coverage
 * masks, replay all committed regional transformations and verify the
 * complete original binary circuit action at each stage. */
export function verifyProgressiveDistributedCnotRegions(
  input: ProgressiveDistributedCnotRegionOptimizerRequest,
  claimed: ProgressiveDistributedCnotRegionOptimizerReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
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
      !safe(r.maximumAggregateTransitionBudget, 1, 100000000) ||
      c.stages.length !== 3
    )
      return mismatch('Original progressive CNOT population invalid');
    const remote = (v: readonly DistributedCnotGate[]) =>
        v.reduce((s, g) => s + (r.placement[g.control] !== r.placement[g.target] ? 1 : 0), 0),
      cost = (v: readonly DistributedCnotGate[]) => v.length + r.remoteGatePenalty * remote(v),
      transform = (v: readonly DistributedCnotGate[]) => {
        const rows = Array.from({ length: r.qubitCount }, (_, i) =>
          Uint8Array.from({ length: r.qubitCount }, (_, j) => (i === j ? 1 : 0)),
        );
        for (const g of v) {
          const a = rows[g.control]!,
            b = rows[g.target]!;
          for (let k = 0; k < r.qubitCount; k++) b[k] = b[k]! ^ a[k]!;
        }
        return rows.map((x) => String(x.reduce((s, b, i) => s + (BigInt(b) << BigInt(i)), 0n)));
      };
    let current = [...r.gates],
      cuts: number[] = [],
      used = 0,
      reserved = 0;
    const stages = [];
    for (const [i, stage] of ['uniform', 'current-boundary', 'remote-centered'].entries()) {
      const before = current,
        beforeCost = cost(before),
        N = current.length,
        L = r.maximumRegionGates,
        centers =
          stage === 'current-boundary'
            ? cuts.filter((x) => x > 0 && x < N)
            : stage === 'remote-centered'
              ? current.flatMap((g, j) =>
                  r.placement[g.control] !== r.placement[g.target] ? [j] : [],
                )
              : [],
        mask = new Uint8Array(N);
      if (stage === 'uniform') mask.fill(1);
      else
        for (const center of centers)
          mask.fill(
            1,
            Math.max(0, center - Math.floor(L / 2)),
            Math.min(N, center + Math.ceil(L / 2)),
          );
      const regions = [];
      for (let j = 0; j < N;) {
        if (!mask[j]) {
          j++;
          continue;
        }
        const start = j;
        while (j < N && mask[j]) j++;
        for (let k = start; k < j; k += L) regions.push({ start: k, end: Math.min(j, k + L) });
      }
      used += regions.length;
      reserved += regions.length * r.maximumTransitions;
      const declared = c.stages[i]!;
      if (
        used > r.maximumRegions ||
        reserved > r.maximumAggregateTransitionBudget ||
        declared.stage !== stage ||
        declared.regions.length !== regions.length
      )
        return mismatch('Original progressive CNOT stage region population or budget differs');
      const output: DistributedCnotGate[] = [],
        records = [],
        nextCuts: number[] = [];
      let pos = 0;
      for (const [j, interval] of regions.entries()) {
        output.push(...before.slice(pos, interval.start));
        const original = before.slice(interval.start, interval.end),
          row = declared.regions[j]!,
          request = {
            qubitCount: r.qubitCount,
            placement: r.placement,
            gates: original,
            remoteGatePenalty: r.remoteGatePenalty,
            maximumStates: r.maximumStates,
            maximumTransitions: r.maximumTransitions,
          };
        if (!equal(row.interval, interval))
          return mismatch('Original current-stage window boundaries differ');
        const replay = verifyFiniteDistributedCnotRegionSynthesis(request, row.proof);
        if ((row.proof.certificate && !replay.certificate) || !equal(replay, row.replay))
          return mismatch('Original local weighted CNOT regional proof differs');
        if (!row.proof.certificate) {
          // Same bounded deterministic producer confirms a withheld diagnostic;
          // no regional optimum or exclusion beyond its finite work is claimed.
          if (!equal(synthesizeFiniteDistributedCnotRegion(request), row.proof))
            return mismatch('Original regional withheld diagnostic differs');
        }
        const replacement =
            replay.certificate && replay.certificate.selectedCost < replay.certificate.originalCost
              ? replay.certificate.replacement
              : original,
          committed = cost(replacement) < cost(original);
        if (!equal(replacement, row.appliedGates) || row.committed !== committed)
          return mismatch('Original regional committed transformation differs');
        records.push({
          interval,
          proof: row.proof,
          replay,
          committed,
          appliedGates: [...replacement],
        });
        output.push(...replacement);
        nextCuts.push(output.length);
        pos = interval.end;
      }
      output.push(...before.slice(pos));
      current = output;
      if (stage === 'uniform') cuts = nextCuts.slice(0, -1);
      if (cost(current) > beforeCost || !equal(transform(before), transform(current)))
        return mismatch('Original progressive CNOT stage changed full linear transform or cost');
      stages.push({
        stage,
        beforeGateCount: before.length,
        afterGateCount: current.length,
        beforeCost,
        afterCost: cost(current),
        regions: records,
      });
    }
    const expected = {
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
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-progressive-distributed-CNOT-region-rewrite') ||
      !Object.is(
        p.scope,
        'finite-progressive-original-CNOT-uniform-boundary-remote-window-weighted-rewrite',
      ) ||
      !equal(c, { ...expected, artifactDigest: digest })
    )
      return mismatch('Original progressive CNOT rewrite or scope differs');
    return {
      status: 'verified-progressive-distributed-CNOT-region-rewrite' as const,
      certificate: {
        artifactDigest: digest,
        originalWeightedCost: expected.originalWeightedCost,
        finalWeightedCost: expected.finalWeightedCost,
        originalRemoteGates: expected.originalRemoteGates,
        finalRemoteGates: expected.finalRemoteGates,
        finalGates: expected.finalGates,
        allCommittedRegionsIndependentlyVerified: true as const,
        globalCircuitOptimumEstablished: false as const,
        physicalCommunicationCostEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
