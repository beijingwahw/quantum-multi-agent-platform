import { createHash } from 'node:crypto';
import { verifyFiniteQsmAccessDag } from './finite-qsm-access-dag-replay.js';
import type {
  FiniteQsmFixedSiteAuxiliaryPlanRequest,
  QsmAuxiliaryIdentity,
  QsmAuxiliaryEvent,
  compileFiniteQsmFixedSiteAuxiliaryPlan,
} from './finite-qsm-fixed-site-auxiliary-plan.js';
export type FiniteQsmFixedSiteAuxiliaryPlanReport = ReturnType<
  typeof compileFiniteQsmFixedSiteAuxiliaryPlan
>;
/** Independently execute the bounded declared cat-auxiliary event trace.
 * It supports any feasible eviction choice, not a claim of greedy or
 * globally minimal entanglement. All exclusive writes must be local. */
export function verifyFiniteQsmFixedSiteAuxiliaryPlan(
  input: FiniteQsmFixedSiteAuxiliaryPlanRequest,
  claimed: FiniteQsmFixedSiteAuxiliaryPlanReport,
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
    const id = (x: string) => typeof x === 'string' && x.trim().length > 0,
      safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumPlannerWork, 1, 100000000) ||
      r.sites.length > 1000 ||
      r.directBellLinks.length > 100000 ||
      r.sites.some((x) => !id(x.id) || !safe(x.maximumLiveDestinationAuxiliaries, 0, 10000))
    )
      return mismatch('Original QSM fixed site population or work cap invalid');
    const bySite = new Map(r.sites.map((x) => [x.id, x.maximumLiveDestinationAuxiliaries])),
      homes = new Map(r.objectHomes.map((x) => [x.objectId, x.siteId])),
      opSites = new Map(r.operationSites.map((x) => [x.operationId, x.siteId])),
      ops = new Map(r.access.operations.map((x) => [x.id, x])),
      link = (a: string, b: string) => JSON.stringify([a, b].sort()),
      links = new Set(r.directBellLinks.map((x) => link(x.a, x.b)));
    if (
      bySite.size !== r.sites.length ||
      homes.size !== r.objectHomes.length ||
      homes.size !== r.access.objectIds.length ||
      r.access.objectIds.some((x) => !bySite.has(homes.get(x) ?? '')) ||
      opSites.size !== r.operationSites.length ||
      opSites.size !== ops.size ||
      [...ops.keys()].some((x) => !bySite.has(opSites.get(x) ?? '')) ||
      links.size !== r.directBellLinks.length ||
      r.directBellLinks.some((x) => x.a === x.b || !bySite.has(x.a) || !bySite.has(x.b)) ||
      new Set(r.executionOrder).size !== ops.size ||
      r.executionOrder.length !== ops.size ||
      r.executionOrder.some((x) => !ops.has(x))
    )
      return mismatch('Original QSM fixed site, object or execution identities invalid');
    const accessReplay = verifyFiniteQsmAccessDag(r.access, c.access);
    if (
      !accessReplay.certificate ||
      JSON.stringify(accessReplay) !== JSON.stringify(c.accessReplay)
    )
      return mismatch('Original QSM access DAG proof differs');
    const totalOperands = r.access.operations.reduce((s, x) => s + x.operands.length, 0),
      work =
        BigInt(totalOperands + 1) *
        BigInt(totalOperands + r.sites.length + r.access.operations.length + 1);
    if (work > BigInt(r.maximumPlannerWork) || c.steps.length !== r.executionOrder.length)
      return mismatch('Original QSM declared work or operation population differs');
    // Each destination has its own set of objects; this avoids trusting
    // producer's composite keys or its LRU bookkeeping.
    const perSite = new Map(r.sites.map((x) => [x.id, new Set<string>()])),
      peak = new Map(r.sites.map((x) => [x.id, 0])),
      rows = new Map(accessReplay.certificate.rows.map((x) => [x.id, x])),
      done = new Set<string>(),
      steps = [];
    let creations = 0,
      reads = 0,
      reuses = 0;
    const identity = (objectId: string, destinationSiteId: string): QsmAuxiliaryIdentity => ({
      objectId,
      homeSiteId: homes.get(objectId)!,
      destinationSiteId,
    });
    const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    for (const [i, operationId] of r.executionOrder.entries()) {
      const s = c.steps[i]!,
        siteId = opSites.get(operationId)!,
        row = rows.get(operationId)!;
      if (
        s.operationId !== operationId ||
        s.siteId !== siteId ||
        row.predecessorIds.some((x) => !done.has(x))
      )
        return mismatch('Original QSM conflicting execution order differs');
      const remote = row.accesses.filter((x) => homes.get(x.objectId) !== siteId),
        required = remote.map((x) => identity(x.objectId, siteId)),
        requiredObjects = new Set(remote.map((x) => x.objectId)),
        exclusive = new Set(
          row.accesses.filter((x) => x.mode === 'write-like').map((x) => x.objectId),
        );
      if (
        remote.some((x) => x.mode === 'write-like') ||
        required.some((x) => !links.has(link(x.homeSiteId, x.destinationSiteId))) ||
        required.length > bySite.get(siteId)! ||
        !equal(required, s.requiredRemoteAuxiliaries)
      )
        return mismatch(
          'Original QSM remote exclusive access, direct link, capacity or required auxiliary differs',
        );
      const initiallyLive = new Set(perSite.get(siteId)),
        created = new Set<string>(),
        before: QsmAuxiliaryEvent[] = [];
      // Bound trace event population before iteration: no legitimate step
      // creates an auxiliary twice; retirements are bounded by prior creations.
      if (s.eventsBefore.length > totalOperands + required.length)
        return mismatch('Original QSM step has excessive event population');
      for (const e of s.eventsBefore) {
        const x = e.auxiliary,
          destination = perSite.get(x.destinationSiteId);
        if (
          !destination ||
          !homes.has(x.objectId) ||
          x.homeSiteId !== homes.get(x.objectId) ||
          x.homeSiteId === x.destinationSiteId
        )
          return mismatch('Original auxiliary source/destination identity invalid');
        if (e.action === 'retire') {
          if (!destination.has(x.objectId))
            return mismatch('Original QSM retirement names a nonexistent live auxiliary');
          if (e.reason === 'before-exclusive-write') {
            if (!exclusive.has(x.objectId))
              return mismatch('Original QSM write retirement is unrelated');
          } else if (e.reason === 'destination-capacity') {
            if (
              x.destinationSiteId !== siteId ||
              requiredObjects.has(x.objectId) ||
              destination.size !== bySite.get(siteId)
            )
              return mismatch('Original QSM capacity retirement invalid');
          } else return mismatch('Original QSM in-step retirement reason invalid');
          destination.delete(x.objectId);
        } else if (Object.is(e.action, 'create')) {
          if (
            e.reason !== 'remote-read' ||
            x.destinationSiteId !== siteId ||
            !requiredObjects.has(x.objectId) ||
            destination.has(x.objectId) ||
            created.has(x.objectId) ||
            !links.has(link(x.homeSiteId, x.destinationSiteId)) ||
            destination.size >= bySite.get(siteId)!
          )
            return mismatch('Original QSM auxiliary creation violates declared need or capacity');
          destination.add(x.objectId);
          created.add(x.objectId);
          creations++;
          peak.set(siteId, Math.max(peak.get(siteId)!, destination.size));
        } else return mismatch('Original QSM auxiliary action invalid');
        before.push({
          action: e.action,
          auxiliary: identity(x.objectId, x.destinationSiteId),
          reason: e.reason,
        });
      }
      for (const site of perSite.values())
        if ([...exclusive].some((x) => site.has(x)))
          return mismatch('Original QSM exclusive write has a live cat auxiliary');
      const actual = perSite.get(siteId)!;
      for (const x of required) {
        if (!actual.has(x.objectId))
          return mismatch('Original QSM gate misses required remote representation');
        reads++;
        if (initiallyLive.has(x.objectId) && !created.has(x.objectId)) reuses++;
      }
      steps.push({
        operationId,
        siteId,
        eventsBefore: before,
        requiredRemoteAuxiliaries: required,
      });
      done.add(operationId);
    }
    const finalRetirements: QsmAuxiliaryEvent[] = [];
    if (c.finalRetirements.length > totalOperands)
      return mismatch('Original QSM excessive final retirement population');
    for (const e of c.finalRetirements) {
      const x = e.auxiliary,
        destination = perSite.get(x.destinationSiteId);
      if (
        e.action !== 'retire' ||
        e.reason !== 'end-of-program' ||
        !destination?.has(x.objectId) ||
        x.homeSiteId !== homes.get(x.objectId)
      )
        return mismatch('Original QSM final retirement is invalid');
      destination.delete(x.objectId);
      finalRetirements.push({
        action: 'retire',
        auxiliary: identity(x.objectId, x.destinationSiteId),
        reason: 'end-of-program',
      });
    }
    if ([...perSite.values()].some((x) => x.size > 0) || creations + reuses !== reads)
      return mismatch('Original QSM auxiliary leak or inconsistent resource ledger');
    const expected = {
        access: c.access,
        accessReplay,
        steps,
        finalRetirements,
        idealDirectBellPairs: creations,
        remoteReadAccesses: reads,
        reusedRemoteReadAccesses: reuses,
        peakDestinationAuxiliaries: r.sites.map((x) => ({
          siteId: x.id,
          peak: peak.get(x.id)!,
        })),
        requiredPlannerWork: String(work),
        fixedHomeOnly: true as const,
        globalProtocolOptimumEstablished: false as const,
        sourceCommunicationMemoryIncluded: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        quantumStateCloned: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-QSM-fixed-site-auxiliary-plan') ||
      !Object.is(p.scope, 'finite-declared-QSM-fixed-home-direct-link-ideal-cat-auxiliary-trace') ||
      !equal(c, { ...expected, artifactDigest: digest })
    )
      return mismatch('Original QSM fixed site event ledger, metrics or scope differs');
    return {
      status: 'verified-declared-QSM-fixed-site-auxiliary-plan' as const,
      certificate: {
        artifactDigest: digest,
        idealDirectBellPairs: creations,
        remoteReadAccesses: reads,
        reusedRemoteReadAccesses: reuses,
        peakDestinationAuxiliaries: expected.peakDestinationAuxiliaries,
        fixedHomeOnly: true as const,
        globalProtocolOptimumEstablished: false as const,
        sourceCommunicationMemoryIncluded: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        quantumStateCloned: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
