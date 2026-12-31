import { createHash } from 'node:crypto';
import { compileFiniteQsmAccessDag } from './finite-qsm-access-dag.js';
import { verifyFiniteQsmAccessDag } from './finite-qsm-access-dag-replay.js';
import {
  compileFiniteQsmDynamicHomeTrace,
  type FiniteQsmDynamicHomeTraceRequest,
} from './finite-qsm-dynamic-home-trace.js';
import { verifyFiniteQsmDynamicHomeTrace } from './finite-qsm-dynamic-home-trace-replay.js';
export interface FiniteQsmDynamicHomeSearchRequest {
  readonly common: Omit<FiniteQsmDynamicHomeTraceRequest, 'steps'>;
  readonly executionOrder: readonly string[];
  readonly maximumSearchNodes: number;
  readonly maximumCompletePlans: number;
  readonly maximumAggregateTraceWork: number;
}
/** Bounded exhaustive declared sequential site/move search. For each
 * operation site, remote write operands are moved; each remote read can
 * independently choose teledata or cat. Every complete candidate is
 * evaluated by the declared deterministic eviction compiler; feasible
 * traces are independently replayed. A work cap returns no optimum. */
export function searchFiniteQsmDynamicHome(input: FiniteQsmDynamicHomeSearchRequest) {
  const r = structuredClone(input),
    scope = 'finite-declared-QSM-exhaustive-sequential-site-and-operand-move-search' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.common.maximumWork, 1, 100000000) ||
    !safe(r.maximumSearchNodes, 1, 100000) ||
    !safe(r.maximumCompletePlans, 1, 4096) ||
    !safe(r.maximumAggregateTraceWork, 1, 100000000) ||
    r.common.access.operations.length > 16 ||
    r.common.sites.length > 8 ||
    r.common.access.operations.some((x) => x.operands.length > 8) ||
    'steps' in r.common
  )
    throw new RangeError('Invalid bounded QSM dynamic search population');
  const access = compileFiniteQsmAccessDag(r.common.access),
    accessReplay = verifyFiniteQsmAccessDag(r.common.access, access);
  if (!accessReplay.certificate)
    return {
      status: 'QSM-dynamic-search-original-access-withheld' as const,
      scope,
      certificate: null,
    };
  const ops = new Map(accessReplay.certificate.rows.map((x) => [x.id, x])),
    siteIds = r.common.sites.map((x) => x.id),
    homes = new Map(r.common.initialObjectHomes.map((x) => [x.objectId, x.siteId]));
  if (
    r.executionOrder.length !== ops.size ||
    new Set(r.executionOrder).size !== ops.size ||
    r.executionOrder.some((x) => !ops.has(x)) ||
    new Set(siteIds).size !== siteIds.length ||
    homes.size !== r.common.initialObjectHomes.length ||
    homes.size !== r.common.access.objectIds.length ||
    r.common.access.objectIds.some((x) => !siteIds.includes(homes.get(x) ?? ''))
  )
    throw new RangeError('Original QSM dynamic search order or home population invalid');
  const done = new Set<string>();
  for (const op of r.executionOrder) {
    if (ops.get(op)!.predecessorIds.some((p) => !done.has(p)))
      throw new RangeError('Original QSM dynamic search order conflicts');
    done.add(op);
  }
  type Steps = FiniteQsmDynamicHomeTraceRequest['steps'];
  type Selected = {
    steps: Steps;
    proof: ReturnType<typeof compileFiniteQsmDynamicHomeTrace>;
    replay: ReturnType<typeof verifyFiniteQsmDynamicHomeTrace>;
    totalIdealDirectBellPairs: number;
    peakTotalResidentQubits: number;
    key: string;
  };
  const ledger: {
    nodes: number;
    complete: number;
    feasible: number;
    withheld: number;
    reservedWork: number;
    best: Selected | null;
    exhausted: boolean;
  } = {
    nodes: 0,
    complete: 0,
    feasible: 0,
    withheld: 0,
    reservedWork: 0,
    best: null,
    exhausted: false,
  };
  const feasibleWithheld = new Set([
    'QSM-dynamic-home-initial-resident-capacity-withheld',
    'QSM-dynamic-home-invalid-direct-move-withheld',
    'QSM-dynamic-home-destination-data-capacity-withheld',
    'QSM-dynamic-home-destination-total-capacity-withheld',
    'QSM-dynamic-home-remote-exclusive-access-withheld',
    'QSM-dynamic-home-missing-direct-link-withheld',
    'QSM-dynamic-home-destination-auxiliary-capacity-withheld',
  ]);
  function visit(i: number, current: Map<string, string>, steps: Steps): void {
    if (ledger.exhausted) return;
    if (++ledger.nodes > r.maximumSearchNodes) {
      ledger.exhausted = true;
      return;
    }
    if (i === r.executionOrder.length) {
      if (
        ++ledger.complete > r.maximumCompletePlans ||
        ledger.reservedWork + r.common.maximumWork > r.maximumAggregateTraceWork
      ) {
        ledger.exhausted = true;
        return;
      }
      ledger.reservedWork += r.common.maximumWork;
      const request = { ...r.common, steps },
        proof = compileFiniteQsmDynamicHomeTrace(request),
        replay = verifyFiniteQsmDynamicHomeTrace(request, proof);
      if (!replay.certificate) {
        if (!feasibleWithheld.has(proof.status)) {
          ledger.exhausted = true;
          return;
        }
        ledger.withheld++;
        return;
      }
      ledger.feasible++;
      const totalIdealDirectBellPairs = replay.certificate.totalIdealDirectBellPairs,
        peakTotalResidentQubits = replay.certificate.peakResidentQubits.reduce(
          (m, s) => Math.max(m, s.total),
          0,
        ),
        key = JSON.stringify(steps),
        v = { steps, proof, replay, totalIdealDirectBellPairs, peakTotalResidentQubits, key },
        old = ledger.best;
      if (
        !old ||
        v.totalIdealDirectBellPairs < old.totalIdealDirectBellPairs ||
        (v.totalIdealDirectBellPairs === old.totalIdealDirectBellPairs &&
          (v.peakTotalResidentQubits < old.peakTotalResidentQubits ||
            (v.peakTotalResidentQubits === old.peakTotalResidentQubits && v.key < old.key)))
      )
        ledger.best = v;
      return;
    }
    const op = ops.get(r.executionOrder[i]!)!;
    for (const site of siteIds) {
      const remoteReads = op.accesses.filter(
        (x) => x.mode === 'read-like' && current.get(x.objectId) !== site,
      );
      for (let mask = 0; mask < 2 ** remoteReads.length; mask++) {
        const optional = new Set(
            remoteReads.filter((_, j) => (mask & (1 << j)) !== 0).map((x) => x.objectId),
          ),
          movesBefore = op.accesses
            .filter(
              (x) =>
                current.get(x.objectId) !== site &&
                (x.mode === 'write-like' || optional.has(x.objectId)),
            )
            .map((x) => ({ objectId: x.objectId, destinationSiteId: site })),
          next = new Map(current);
        for (const x of movesBefore) next.set(x.objectId, site);
        visit(i + 1, next, [...steps, { operationId: op.id, executionSiteId: site, movesBefore }]);
        if (Object.is(ledger.exhausted, true)) return;
      }
    }
  }
  visit(0, homes, []);
  if (ledger.exhausted)
    return {
      status: 'QSM-dynamic-search-complete-population-withheld' as const,
      scope,
      certificate: null,
    };
  const certificate = {
    access,
    accessReplay,
    visitedSearchNodes: ledger.nodes,
    examinedCompletePlans: ledger.complete,
    feasiblePlans: ledger.feasible,
    infeasibleDeclaredResourcePlans: ledger.withheld,
    reservedTraceWork: ledger.reservedWork,
    selected: ledger.best,
    completeDeclaredSiteMoveMenuWithFixedEvictionPolicyEstablished: true as const,
    globalAuxiliaryEvictionOptimumEstablished: false as const,
    globalAsynchronousPolicyOptimumEstablished: false as const,
    physicalNetworkTimingOrFidelityEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-QSM-dynamic-home-search' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
