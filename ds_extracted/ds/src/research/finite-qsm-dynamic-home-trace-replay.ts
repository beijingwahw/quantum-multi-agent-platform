import { createHash } from 'node:crypto';
import { verifyFiniteQsmAccessDag } from './finite-qsm-access-dag-replay.js';
import type { QsmAuxiliaryIdentity } from './finite-qsm-fixed-site-auxiliary-plan.js';
import type {
  FiniteQsmDynamicHomeTraceRequest,
  QsmDynamicHomeEvent,
  compileFiniteQsmDynamicHomeTrace,
} from './finite-qsm-dynamic-home-trace.js';
export type FiniteQsmDynamicHomeTraceReport = ReturnType<typeof compileFiniteQsmDynamicHomeTrace>;
/** Independently replay the declared dynamic trace using separate data
 * and auxiliary resident sets per site. Validate original move order,
 * exclusive fences, capacities, and ideal direct Bell ledger. */
export function verifyFiniteQsmDynamicHomeTrace(
  input: FiniteQsmDynamicHomeTraceRequest,
  claimed: FiniteQsmDynamicHomeTraceReport,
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
        Number.isSafeInteger(x) && x >= min && x <= max,
      equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (
      !safe(r.maximumWork, 1, 100000000) ||
      r.sites.length > 1000 ||
      r.directBellLinks.length > 100000 ||
      r.sites.some(
        (x) =>
          !id(x.id) ||
          !safe(x.maximumDataQubits, 0, 10000) ||
          !safe(x.maximumLiveDestinationAuxiliaries, 0, 10000) ||
          !safe(x.maximumTotalResidentQubits, 0, 20000),
      )
    )
      return mismatch('Original QSM dynamic site resource declaration invalid');
    const sites = new Map(r.sites.map((x) => [x.id, x])),
      home = new Map(r.initialObjectHomes.map((x) => [x.objectId, x.siteId])),
      ops = new Map(r.access.operations.map((x) => [x.id, x])),
      link = (a: string, b: string) => JSON.stringify([a, b].sort()),
      links = new Set(r.directBellLinks.map((x) => link(x.a, x.b)));
    if (
      sites.size !== r.sites.length ||
      home.size !== r.initialObjectHomes.length ||
      home.size !== r.access.objectIds.length ||
      r.access.objectIds.some((x) => !sites.has(home.get(x) ?? '')) ||
      links.size !== r.directBellLinks.length ||
      r.directBellLinks.some((x) => x.a === x.b || !sites.has(x.a) || !sites.has(x.b)) ||
      r.steps.length !== ops.size ||
      new Set(r.steps.map((x) => x.operationId)).size !== ops.size ||
      r.steps.some(
        (x) =>
          !ops.has(x.operationId) ||
          !sites.has(x.executionSiteId) ||
          new Set(x.movesBefore.map((m) => m.objectId)).size !== x.movesBefore.length ||
          x.movesBefore.some(
            (m) =>
              !ops.get(x.operationId)!.operands.includes(m.objectId) ||
              m.destinationSiteId !== x.executionSiteId,
          ),
      ) ||
      c.trace.length !== r.steps.length
    )
      return mismatch('Original QSM dynamic sites, links and move identities invalid');
    const accessReplay = verifyFiniteQsmAccessDag(r.access, c.access);
    if (!accessReplay.certificate || !equal(accessReplay, c.accessReplay))
      return mismatch('Original QSM dynamic access proof differs');
    const total = r.access.operations.reduce((s, x) => s + x.operands.length, 0),
      moves = r.steps.reduce((s, x) => s + x.movesBefore.length, 0),
      work =
        BigInt(total + moves + 1) *
        BigInt(total + moves + r.sites.length + r.access.objectIds.length + 1);
    if (work > BigInt(r.maximumWork)) return mismatch('Original QSM dynamic trace work exceeded');
    const data = new Map(r.sites.map((s) => [s.id, new Set<string>()])),
      aux = new Map(r.sites.map((s) => [s.id, new Map<string, string>()])),
      peak = new Map(r.sites.map((s) => [s.id, { data: 0, auxiliary: 0, total: 0 }])),
      rows = new Map(accessReplay.certificate.rows.map((x) => [x.id, x])),
      done = new Set<string>(),
      trace = [];
    for (const [object, site] of home) data.get(site)!.add(object);
    const capacity = (site: string) => {
        const d = data.get(site)!.size,
          a = aux.get(site)!.size,
          s = sites.get(site)!;
        return (
          d <= s.maximumDataQubits &&
          a <= s.maximumLiveDestinationAuxiliaries &&
          d + a <= s.maximumTotalResidentQubits
        );
      },
      update = (site: string) => {
        const d = data.get(site)!.size,
          a = aux.get(site)!.size,
          v = peak.get(site)!;
        peak.set(site, {
          data: Math.max(v.data, d),
          auxiliary: Math.max(v.auxiliary, a),
          total: Math.max(v.total, d + a),
        });
      },
      existsElsewhere = (object: string) => [...aux.values()].some((s) => s.has(object)),
      ident = (objectId: string, destinationSiteId: string): QsmAuxiliaryIdentity => ({
        objectId,
        homeSiteId: home.get(objectId)!,
        destinationSiteId,
      });
    for (const s of r.sites) {
      if (!capacity(s.id)) return mismatch('Original QSM initial resident capacity exceeded');
      update(s.id);
    }
    let moveCount = 0,
      catCount = 0,
      reads = 0,
      reuses = 0;
    for (const [i, step] of r.steps.entries()) {
      const row = rows.get(step.operationId)!,
        s = c.trace[i]!,
        site = step.executionSiteId,
        resources = sites.get(site)!;
      if (
        s.operationId !== step.operationId ||
        s.executionSiteId !== site ||
        row.predecessorIds.some((x) => !done.has(x)) ||
        s.eventsBefore.length > 2 * (total + moves) + step.movesBefore.length
      )
        return mismatch('Original QSM conflicting step order or excessive trace population');
      let moveIndex = 0;
      const events: QsmDynamicHomeEvent[] = [],
        created = new Set<string>(),
        exclusive = new Set(
          row.accesses.filter((x) => x.mode === 'write-like').map((x) => x.objectId),
        );
      for (const e of s.eventsBefore) {
        if (e.action === 'move') {
          const expected = step.movesBefore[moveIndex],
            from = home.get(e.objectId);
          if (
            expected?.objectId !== e.objectId ||
            expected.destinationSiteId !== e.destinationSiteId ||
            e.destinationSiteId !== site ||
            !from ||
            from !== e.sourceSiteId ||
            from === site ||
            !links.has(link(from, site)) ||
            existsElsewhere(e.objectId) ||
            !data.get(from)!.has(e.objectId)
          )
            return mismatch(
              'Original QSM data move order, link, unique home or retirement differs',
            );
          data.get(from)!.delete(e.objectId);
          data.get(site)!.add(e.objectId);
          home.set(e.objectId, site);
          if (!capacity(site))
            return mismatch('Original QSM moved data exceeds declared resident capacity');
          moveIndex++;
          moveCount++;
          update(site);
          events.push({
            action: 'move',
            objectId: e.objectId,
            sourceSiteId: from,
            destinationSiteId: site,
          });
          continue;
        }
        const x = e.auxiliary,
          destination = aux.get(x.destinationSiteId);
        if (
          !destination ||
          !home.has(x.objectId) ||
          x.homeSiteId !== home.get(x.objectId) ||
          x.homeSiteId === x.destinationSiteId
        )
          return mismatch('Original QSM auxiliary home identity differs');
        if (e.action === 'retire') {
          if (destination.get(x.objectId) !== x.homeSiteId)
            return mismatch('Original QSM retirement names no current live auxiliary');
          if (e.reason === 'before-data-move') {
            if (step.movesBefore[moveIndex]?.objectId !== x.objectId)
              return mismatch('Original QSM move retirement does not match next declared move');
          } else if (e.reason === 'before-exclusive-write') {
            if (moveIndex !== step.movesBefore.length || !exclusive.has(x.objectId))
              return mismatch('Original QSM exclusive-write retirement unrelated');
          } else if (e.reason === 'destination-capacity') {
            if (x.destinationSiteId !== site)
              return mismatch('Original QSM capacity retirement wrong site');
            if (moveIndex < step.movesBefore.length) {
              if (data.get(site)!.size + destination.size !== resources.maximumTotalResidentQubits)
                return mismatch('Original QSM data move retirement not capacity driven');
            } else {
              const needed = row.accesses.some(
                (v) => v.objectId === x.objectId && home.get(v.objectId) !== site,
              );
              if (
                needed ||
                (destination.size !== resources.maximumLiveDestinationAuxiliaries &&
                  data.get(site)!.size + destination.size !== resources.maximumTotalResidentQubits)
              )
                return mismatch(
                  'Original QSM required representation or capacity retirement invalid',
                );
            }
          } else return mismatch('Original QSM dynamic retirement reason invalid');
          destination.delete(x.objectId);
        } else if (Object.is(e.action, 'create')) {
          if (
            moveIndex !== step.movesBefore.length ||
            e.reason !== 'remote-read' ||
            x.destinationSiteId !== site ||
            destination.has(x.objectId) ||
            created.has(x.objectId) ||
            !row.accesses.some((v) => v.objectId === x.objectId && v.mode === 'read-like') ||
            !links.has(link(x.homeSiteId, site))
          )
            return mismatch('Original QSM dynamic remote representation creation invalid');
          destination.set(x.objectId, x.homeSiteId);
          created.add(x.objectId);
          catCount++;
          if (!capacity(site))
            return mismatch('Original QSM cat creation exceeds declared resident capacity');
          update(site);
        } else return mismatch('Original QSM dynamic event action invalid');
        events.push({
          action: e.action,
          auxiliary: ident(x.objectId, x.destinationSiteId),
          reason: e.reason,
        });
      }
      if (
        moveIndex !== step.movesBefore.length ||
        [...exclusive].some((x) => home.get(x) !== site || existsElsewhere(x))
      )
        return mismatch('Original QSM exclusive write lacks local unique data home');
      const required = row.accesses
        .filter((x) => home.get(x.objectId) !== site)
        .map((x) => ident(x.objectId, site));
      for (const x of required) {
        if (aux.get(site)!.get(x.objectId) !== x.homeSiteId)
          return mismatch('Original QSM remote read missing its current representation');
        reads++;
        if (!created.has(x.objectId)) reuses++;
      }
      if (!equal(required, s.requiredRemoteAuxiliaries))
        return mismatch('Original QSM required remote access list differs');
      trace.push({
        operationId: step.operationId,
        executionSiteId: site,
        eventsBefore: events,
        requiredRemoteAuxiliaries: required,
      });
      done.add(step.operationId);
    }
    const finalRetirements: QsmDynamicHomeEvent[] = [];
    if (c.finalRetirements.length > total)
      return mismatch('Original QSM final retirement population excessive');
    for (const e of c.finalRetirements) {
      if (e.action !== 'retire' || e.reason !== 'end-of-program')
        return mismatch('Original QSM terminal event is not retirement');
      const x = e.auxiliary,
        destination = aux.get(x.destinationSiteId);
      if (destination?.get(x.objectId) !== x.homeSiteId || x.homeSiteId !== home.get(x.objectId))
        return mismatch('Original QSM terminal auxiliary identity differs');
      destination.delete(x.objectId);
      finalRetirements.push({
        action: 'retire',
        auxiliary: ident(x.objectId, x.destinationSiteId),
        reason: 'end-of-program',
      });
    }
    if ([...aux.values()].some((x) => x.size !== 0) || catCount + reuses !== reads)
      return mismatch('Original QSM dynamic trace auxiliary leak or cost ledger differs');
    const expected = {
        access: c.access,
        accessReplay,
        trace,
        finalRetirements,
        finalObjectHomes: r.access.objectIds.map((objectId) => ({
          objectId,
          siteId: home.get(objectId)!,
        })),
        idealTeledataBellPairs: moveCount,
        idealCatBellPairs: catCount,
        totalIdealDirectBellPairs: moveCount + catCount,
        remoteReadAccesses: reads,
        reusedRemoteReadAccesses: reuses,
        peakResidentQubits: r.sites.map((s) => ({ siteId: s.id, ...peak.get(s.id)! })),
        requiredWork: String(work),
        sequentialDeclaredTraceOnly: true as const,
        transientCommunicationMemoryIncluded: false as const,
        globalDynamicPolicyOptimumEstablished: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        quantumStateCloned: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-QSM-dynamic-home-trace') ||
      !Object.is(
        p.scope,
        'finite-declared-QSM-sequential-dynamic-home-direct-link-ideal-teledata-cat-trace',
      ) ||
      !equal(c, { ...expected, artifactDigest: digest })
    )
      return mismatch('Original QSM dynamic trace or exact ideal cost ledger differs');
    return {
      status: 'verified-declared-QSM-dynamic-home-trace' as const,
      certificate: {
        artifactDigest: digest,
        finalObjectHomes: expected.finalObjectHomes,
        idealTeledataBellPairs: moveCount,
        idealCatBellPairs: catCount,
        totalIdealDirectBellPairs: moveCount + catCount,
        peakResidentQubits: expected.peakResidentQubits,
        sequentialDeclaredTraceOnly: true as const,
        transientCommunicationMemoryIncluded: false as const,
        globalDynamicPolicyOptimumEstablished: false as const,
        physicalNetworkTimingOrFidelityEstablished: false as const,
        quantumStateCloned: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
