import { createHash } from 'node:crypto';
import { verifyFiniteQsmAccessDag } from './finite-qsm-access-dag-replay.js';
import {
  compileFiniteQsmDynamicHomeTrace,
  type FiniteQsmDynamicHomeTraceRequest,
} from './finite-qsm-dynamic-home-trace.js';
import { verifyFiniteQsmDynamicHomeTrace } from './finite-qsm-dynamic-home-trace-replay.js';
import type {
  FiniteQsmDynamicHomeSearchRequest,
  searchFiniteQsmDynamicHome,
} from './finite-qsm-dynamic-home-search.js';
export type FiniteQsmDynamicHomeSearchReport = ReturnType<typeof searchFiniteQsmDynamicHome>;
/** Independently breadth-first enumerate site and all remote-operand
 * movement masks, rejecting masks omitting an exclusive operand. The
 * deterministic trace compiler evaluates each leaf; all feasible traces
 * replay independently. Not a proof over all eviction choices. */
export function verifyFiniteQsmDynamicHomeSearch(
  input: FiniteQsmDynamicHomeSearchRequest,
  claimed: FiniteQsmDynamicHomeSearchReport,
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
      Number.isSafeInteger(x) && x >= min && x <= max;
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
      return mismatch('Original QSM dynamic bounded search population invalid');
    const accessReplay = verifyFiniteQsmAccessDag(r.common.access, c.access);
    if (
      !accessReplay.certificate ||
      JSON.stringify(accessReplay) !== JSON.stringify(c.accessReplay)
    )
      return mismatch('Original QSM dynamic search access proof differs');
    const ops = new Map(accessReplay.certificate.rows.map((x) => [x.id, x])),
      sites = r.common.sites.map((x) => x.id),
      home = new Map(r.common.initialObjectHomes.map((x) => [x.objectId, x.siteId]));
    if (
      r.executionOrder.length !== ops.size ||
      new Set(r.executionOrder).size !== ops.size ||
      r.executionOrder.some((x) => !ops.has(x)) ||
      new Set(sites).size !== sites.length ||
      home.size !== r.common.initialObjectHomes.length ||
      home.size !== r.common.access.objectIds.length ||
      r.common.access.objectIds.some((x) => !sites.includes(home.get(x) ?? ''))
    )
      return mismatch('Original QSM dynamic search order or home population invalid');
    const done = new Set<string>();
    for (const op of r.executionOrder) {
      if (ops.get(op)!.predecessorIds.some((p) => !done.has(p)))
        return mismatch('Original dynamic search conflicting execution order');
      done.add(op);
    }
    type Steps = FiniteQsmDynamicHomeTraceRequest['steps'];
    let frontier: Array<{ homes: Map<string, string>; steps: Steps }> = [
        { homes: home, steps: [] },
      ],
      visitedSearchNodes = 1;
    for (const operationId of r.executionOrder) {
      const op = ops.get(operationId)!,
        next: typeof frontier = [];
      for (const old of frontier)
        for (const site of sites) {
          const remote = op.accesses.filter((x) => old.homes.get(x.objectId) !== site);
          for (let mask = 0; mask < 2 ** remote.length; mask++) {
            const move = remote.filter((_, j) => Math.floor(mask / 2 ** j) % 2 === 1);
            if (remote.some((x) => x.mode === 'write-like' && !move.includes(x))) continue;
            const movesBefore = move.map((x) => ({
                objectId: x.objectId,
                destinationSiteId: site,
              })),
              homes = new Map(old.homes);
            for (const m of movesBefore) homes.set(m.objectId, site);
            next.push({
              homes,
              steps: [...old.steps, { operationId, executionSiteId: site, movesBefore }],
            });
            if (++visitedSearchNodes > r.maximumSearchNodes)
              return mismatch('Original QSM dynamic search nodes withheld');
          }
        }
      frontier = next;
    }
    if (
      frontier.length > r.maximumCompletePlans ||
      frontier.length * r.common.maximumWork > r.maximumAggregateTraceWork
    )
      return mismatch('Original QSM dynamic complete population withheld');
    const infeasible = new Set([
      'QSM-dynamic-home-initial-resident-capacity-withheld',
      'QSM-dynamic-home-invalid-direct-move-withheld',
      'QSM-dynamic-home-destination-data-capacity-withheld',
      'QSM-dynamic-home-destination-total-capacity-withheld',
      'QSM-dynamic-home-remote-exclusive-access-withheld',
      'QSM-dynamic-home-missing-direct-link-withheld',
      'QSM-dynamic-home-destination-auxiliary-capacity-withheld',
    ]);
    let feasiblePlans = 0,
      infeasibleDeclaredResourcePlans = 0,
      best: null | {
        steps: Steps;
        proof: ReturnType<typeof compileFiniteQsmDynamicHomeTrace>;
        replay: ReturnType<typeof verifyFiniteQsmDynamicHomeTrace>;
        totalIdealDirectBellPairs: number;
        peakTotalResidentQubits: number;
        key: string;
      } = null;
    for (const leaf of frontier) {
      const request = { ...r.common, steps: leaf.steps },
        proof = compileFiniteQsmDynamicHomeTrace(request),
        replay = verifyFiniteQsmDynamicHomeTrace(request, proof);
      if (!replay.certificate) {
        if (!infeasible.has(proof.status))
          return mismatch('Original QSM dynamic trace proof/work withheld');
        infeasibleDeclaredResourcePlans++;
        continue;
      }
      feasiblePlans++;
      const totalIdealDirectBellPairs = replay.certificate.totalIdealDirectBellPairs,
        peakTotalResidentQubits = Math.max(
          0,
          ...replay.certificate.peakResidentQubits.map((x) => x.total),
        ),
        key = JSON.stringify(leaf.steps);
      if (
        !best ||
        totalIdealDirectBellPairs < best.totalIdealDirectBellPairs ||
        (totalIdealDirectBellPairs === best.totalIdealDirectBellPairs &&
          (peakTotalResidentQubits < best.peakTotalResidentQubits ||
            (peakTotalResidentQubits === best.peakTotalResidentQubits && key < best.key)))
      )
        best = {
          steps: leaf.steps,
          proof,
          replay,
          totalIdealDirectBellPairs,
          peakTotalResidentQubits,
          key,
        };
    }
    const expected = {
        access: c.access,
        accessReplay,
        visitedSearchNodes,
        examinedCompletePlans: frontier.length,
        feasiblePlans,
        infeasibleDeclaredResourcePlans,
        reservedTraceWork: frontier.length * r.common.maximumWork,
        selected: best,
        completeDeclaredSiteMoveMenuWithFixedEvictionPolicyEstablished: true as const,
        globalAuxiliaryEvictionOptimumEstablished: false as const,
        globalAsynchronousPolicyOptimumEstablished: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-QSM-dynamic-home-search') ||
      !Object.is(
        p.scope,
        'finite-declared-QSM-exhaustive-sequential-site-and-operand-move-search',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original independently enumerated QSM site/move search or selected trace differs',
      );
    return {
      status: 'verified-declared-QSM-dynamic-home-search' as const,
      certificate: {
        artifactDigest: digest,
        selected: best
          ? {
              steps: best.steps,
              totalIdealDirectBellPairs: best.totalIdealDirectBellPairs,
              peakTotalResidentQubits: best.peakTotalResidentQubits,
            }
          : null,
        completeDeclaredSiteMoveMenuWithFixedEvictionPolicyEstablished: true as const,
        globalAuxiliaryEvictionOptimumEstablished: false as const,
        globalAsynchronousPolicyOptimumEstablished: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
