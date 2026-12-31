import { createHash } from 'node:crypto';
import { verifyProgressiveDistributedCnotRegions } from './progressive-distributed-cnot-region-optimizer-replay.js';
import { verifyFiniteQsmDynamicHomeSearch } from './finite-qsm-dynamic-home-search-replay.js';
import type { FiniteQsmDynamicHomeSearchRequest } from './finite-qsm-dynamic-home-search.js';
import type { DistributedCnotGate } from './finite-distributed-cnot-region-synthesis.js';
import type {
  ProgressiveCnotQsmDynamicComparisonRequest,
  compileProgressiveCnotQsmDynamicComparison,
} from './progressive-cnot-qsm-dynamic-comparison.js';
export type ProgressiveCnotQsmDynamicComparisonReport = ReturnType<
  typeof compileProgressiveCnotQsmDynamicComparison
>;
export function verifyProgressiveCnotQsmDynamicComparison(
  input: ProgressiveCnotQsmDynamicComparisonRequest,
  claimed: ProgressiveCnotQsmDynamicComparisonReport,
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
      !safe(r.compiler.qubitCount, 1, 8) ||
      !safe(r.compiler.gates.length, 0, 16) ||
      !safe(r.qsm.declaredCnotDurationTicks, 1, 100000000) ||
      !safe(r.qsm.maximumAccessWork, 1, 100000000) ||
      !safe(r.qsm.maximumTraceWork, 1, 100000000)
    )
      return mismatch('Original CNOT-to-QSM declaration invalid');
    const compilerReplay = verifyProgressiveDistributedCnotRegions(r.compiler, c.compiler);
    if (
      !compilerReplay.certificate ||
      !equal(compilerReplay, c.compilerReplay) ||
      compilerReplay.certificate.finalGates.length > 16
    )
      return mismatch('Original progressive exact CNOT proof or optimized word width differs');
    const build = (word: readonly DistributedCnotGate[]): FiniteQsmDynamicHomeSearchRequest => {
      const objectIds = Array.from({ length: r.compiler.qubitCount }, (_, i) => 'q' + i),
        operations = word.map((g, i) => ({
          id: 'g' + i,
          gate: 'cx' as const,
          operands: ['q' + g.control, 'q' + g.target],
          durationTicks: r.qsm.declaredCnotDurationTicks,
        }));
      return {
        common: {
          access: { objectIds, operations, maximumWork: r.qsm.maximumAccessWork },
          initialObjectHomes: r.compiler.placement.map((siteId, i) => ({
            objectId: 'q' + i,
            siteId,
          })),
          sites: r.qsm.sites,
          directBellLinks: r.qsm.directBellLinks,
          maximumWork: r.qsm.maximumTraceWork,
        },
        executionOrder: operations.map((x) => x.id),
        maximumSearchNodes: r.qsm.maximumSearchNodes,
        maximumCompletePlans: r.qsm.maximumCompletePlans,
        maximumAggregateTraceWork: r.qsm.maximumAggregateTraceWork,
      };
    };
    const originalRequest = build(r.compiler.gates),
      optimizedRequest = build(compilerReplay.certificate.finalGates);
    if (!equal(originalRequest, c.originalRequest) || !equal(optimizedRequest, c.optimizedRequest))
      return mismatch('Original CNOT words or common QSM placement inputs differ');
    const originalReplay = verifyFiniteQsmDynamicHomeSearch(originalRequest, c.original),
      optimizedReplay = verifyFiniteQsmDynamicHomeSearch(optimizedRequest, c.optimized);
    if (
      !originalReplay.certificate ||
      !optimizedReplay.certificate ||
      !equal(originalReplay, c.originalReplay) ||
      !equal(optimizedReplay, c.optimizedReplay)
    )
      return mismatch('Original independently replayed dynamic QSM comparisons differ');
    const a = originalReplay.certificate.selected,
      b = optimizedReplay.certificate.selected,
      costA = compilerReplay.certificate.originalWeightedCost,
      costB = compilerReplay.certificate.finalWeightedCost;
    let selected: 'original' | 'optimized' | null = null;
    if (a) selected = 'original';
    if (
      b &&
      (!a ||
        b.totalIdealDirectBellPairs < a.totalIdealDirectBellPairs ||
        (b.totalIdealDirectBellPairs === a.totalIdealDirectBellPairs && costB < costA))
    )
      selected = 'optimized';
    const metrics = {
        originalWeightedCost: costA,
        optimizedWeightedCost: costB,
        originalIdealDirectBellPairs: a?.totalIdealDirectBellPairs ?? null,
        optimizedIdealDirectBellPairs: b?.totalIdealDirectBellPairs ?? null,
        selected,
        optimizedDeclaredDynamicPairCostNonincreasing:
          b !== null && a !== null && b.totalIdealDirectBellPairs <= a.totalIdealDirectBellPairs,
      },
      expected = {
        compiler: c.compiler,
        compilerReplay,
        originalRequest,
        optimizedRequest,
        original: c.original,
        originalReplay,
        optimized: c.optimized,
        optimizedReplay,
        metrics,
        globalCircuitOrAsynchronousPolicyOptimumEstablished: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-progressive-CNOT-QSM-dynamic-comparison') ||
      !Object.is(
        p.scope,
        'finite-original-and-equivalent-progressive-CNOT-declared-dynamic-QSM-resource-comparison',
      ) ||
      !equal(c, { ...expected, artifactDigest: digest })
    )
      return mismatch('Original compiler and communication resource comparison differs');
    return {
      status: 'verified-declared-progressive-CNOT-QSM-dynamic-comparison' as const,
      certificate: {
        artifactDigest: digest,
        metrics,
        globalCircuitOrAsynchronousPolicyOptimumEstablished: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
