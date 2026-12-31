import { createHash } from 'node:crypto';
import {
  optimizeProgressiveDistributedCnotRegions,
  type ProgressiveDistributedCnotRegionOptimizerRequest,
} from './progressive-distributed-cnot-region-optimizer.js';
import { verifyProgressiveDistributedCnotRegions } from './progressive-distributed-cnot-region-optimizer-replay.js';
import {
  searchFiniteQsmDynamicHome,
  type FiniteQsmDynamicHomeSearchRequest,
} from './finite-qsm-dynamic-home-search.js';
import { verifyFiniteQsmDynamicHomeSearch } from './finite-qsm-dynamic-home-search-replay.js';
import type { DistributedCnotGate } from './finite-distributed-cnot-region-synthesis.js';
export interface ProgressiveCnotQsmDynamicComparisonRequest {
  readonly compiler: ProgressiveDistributedCnotRegionOptimizerRequest;
  readonly qsm: {
    readonly sites: FiniteQsmDynamicHomeSearchRequest['common']['sites'];
    readonly directBellLinks: FiniteQsmDynamicHomeSearchRequest['common']['directBellLinks'];
    readonly declaredCnotDurationTicks: number;
    readonly maximumAccessWork: number;
    readonly maximumTraceWork: number;
    readonly maximumSearchNodes: number;
    readonly maximumCompletePlans: number;
    readonly maximumAggregateTraceWork: number;
  };
}
/** Compare original and exactly equivalent progressive-rewritten CNOT
 * words in a common dynamic QSM model. The remote-gate proxy cannot
 * substitute for ideal cat/teledata pair cost under the declared policy. */
export function compileProgressiveCnotQsmDynamicComparison(
  input: ProgressiveCnotQsmDynamicComparisonRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-and-equivalent-progressive-CNOT-declared-dynamic-QSM-resource-comparison' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.compiler.qubitCount, 1, 8) ||
    !safe(r.compiler.gates.length, 0, 16) ||
    !safe(r.qsm.declaredCnotDurationTicks, 1, 100000000) ||
    !safe(r.qsm.maximumAccessWork, 1, 100000000) ||
    !safe(r.qsm.maximumTraceWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded actual CNOT-to-QSM model population or timing');
  const compiler = optimizeProgressiveDistributedCnotRegions(r.compiler),
    compilerReplay = verifyProgressiveDistributedCnotRegions(r.compiler, compiler);
  if (!compilerReplay.certificate)
    return {
      status: 'progressive-CNOT-QSM-original-compiler-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const ids = Array.from({ length: r.compiler.qubitCount }, (_, i) => 'q' + i),
    request = (gates: readonly DistributedCnotGate[]): FiniteQsmDynamicHomeSearchRequest => {
      const operations = gates.map((g, i) => ({
        id: 'g' + i,
        gate: 'cx' as const,
        operands: [ids[g.control]!, ids[g.target]!],
        durationTicks: r.qsm.declaredCnotDurationTicks,
      }));
      return {
        common: {
          access: { objectIds: ids, operations, maximumWork: r.qsm.maximumAccessWork },
          initialObjectHomes: ids.map((x, i) => ({
            objectId: x,
            siteId: r.compiler.placement[i]!,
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
  const originalRequest = request(r.compiler.gates),
    optimizedRequest = request(compilerReplay.certificate.finalGates);
  if (optimizedRequest.executionOrder.length > 16)
    return {
      status: 'progressive-CNOT-QSM-optimized-word-search-width-withheld' as const,
      scope,
      certificate: null,
    };
  const original = searchFiniteQsmDynamicHome(originalRequest),
    originalReplay = verifyFiniteQsmDynamicHomeSearch(originalRequest, original),
    optimized = searchFiniteQsmDynamicHome(optimizedRequest),
    optimizedReplay = verifyFiniteQsmDynamicHomeSearch(optimizedRequest, optimized);
  if (!originalReplay.certificate || !optimizedReplay.certificate)
    return {
      status: 'progressive-CNOT-QSM-common-dynamic-search-withheld' as const,
      scope,
      certificate: null,
    };
  const base = originalReplay.certificate.selected,
    rewritten = optimizedReplay.certificate.selected,
    selected =
      rewritten &&
      (!base ||
        rewritten.totalIdealDirectBellPairs < base.totalIdealDirectBellPairs ||
        (rewritten.totalIdealDirectBellPairs === base.totalIdealDirectBellPairs &&
          compilerReplay.certificate.finalWeightedCost <
            compilerReplay.certificate.originalWeightedCost))
        ? ('optimized' as const)
        : base
          ? ('original' as const)
          : null;
  const metrics = {
    originalWeightedCost: compilerReplay.certificate.originalWeightedCost,
    optimizedWeightedCost: compilerReplay.certificate.finalWeightedCost,
    originalIdealDirectBellPairs: base?.totalIdealDirectBellPairs ?? null,
    optimizedIdealDirectBellPairs: rewritten?.totalIdealDirectBellPairs ?? null,
    selected,
    optimizedDeclaredDynamicPairCostNonincreasing:
      rewritten !== null &&
      base !== null &&
      rewritten.totalIdealDirectBellPairs <= base.totalIdealDirectBellPairs,
  };
  const certificate = {
    compiler,
    compilerReplay,
    originalRequest,
    optimizedRequest,
    original,
    originalReplay,
    optimized,
    optimizedReplay,
    metrics,
    globalCircuitOrAsynchronousPolicyOptimumEstablished: false as const,
    physicalNetworkTimingOrFidelityEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-progressive-CNOT-QSM-dynamic-comparison' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
