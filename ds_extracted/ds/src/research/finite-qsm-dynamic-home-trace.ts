import { createHash } from 'node:crypto';
import {
  compileFiniteQsmAccessDag,
  type FiniteQsmAccessDagRequest,
} from './finite-qsm-access-dag.js';
import { verifyFiniteQsmAccessDag } from './finite-qsm-access-dag-replay.js';
import type { QsmAuxiliaryIdentity } from './finite-qsm-fixed-site-auxiliary-plan.js';
export interface FiniteQsmDynamicHomeTraceRequest {
  readonly access: FiniteQsmAccessDagRequest;
  readonly initialObjectHomes: ReadonlyArray<{
    readonly objectId: string;
    readonly siteId: string;
  }>;
  readonly sites: ReadonlyArray<{
    readonly id: string;
    readonly maximumDataQubits: number;
    readonly maximumLiveDestinationAuxiliaries: number;
    readonly maximumTotalResidentQubits: number;
  }>;
  readonly directBellLinks: ReadonlyArray<{ readonly a: string; readonly b: string }>;
  readonly steps: ReadonlyArray<{
    readonly operationId: string;
    readonly executionSiteId: string;
    readonly movesBefore: ReadonlyArray<{
      readonly objectId: string;
      readonly destinationSiteId: string;
    }>;
  }>;
  readonly maximumWork: number;
}
export type QsmDynamicHomeEvent =
  | {
      readonly action: 'create' | 'retire';
      readonly auxiliary: QsmAuxiliaryIdentity;
      readonly reason:
        | 'remote-read'
        | 'before-exclusive-write'
        | 'before-data-move'
        | 'destination-capacity'
        | 'end-of-program';
    }
  | {
      readonly action: 'move';
      readonly objectId: string;
      readonly sourceSiteId: string;
      readonly destinationSiteId: string;
    };
/** Finite sequential declared QSM relocation trace. Each declared move
 * first retires all live representations of its object, then changes
 * its sole data home. Direct ideal Bell cost and resident memory only;
 * transient communication memory, real timing/fidelity and dynamic
 * policy optimality are outside this model. */
export function compileFiniteQsmDynamicHomeTrace(input: FiniteQsmDynamicHomeTraceRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-QSM-sequential-dynamic-home-direct-link-ideal-teledata-cat-trace' as const,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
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
    throw new RangeError('Invalid original QSM dynamic site resource declaration');
  const sites = new Map(r.sites.map((x) => [x.id, x])),
    homes = new Map(r.initialObjectHomes.map((x) => [x.objectId, x.siteId])),
    ops = new Map(r.access.operations.map((x) => [x.id, x])),
    link = (a: string, b: string) => JSON.stringify([a, b].sort()),
    links = new Set(r.directBellLinks.map((x) => link(x.a, x.b)));
  if (
    sites.size !== r.sites.length ||
    homes.size !== r.initialObjectHomes.length ||
    homes.size !== r.access.objectIds.length ||
    r.access.objectIds.some((x) => !sites.has(homes.get(x) ?? '')) ||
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
    )
  )
    throw new RangeError('Original QSM dynamic homes, links, steps or move population invalid');
  const access = compileFiniteQsmAccessDag(r.access),
    accessReplay = verifyFiniteQsmAccessDag(r.access, access);
  if (!accessReplay.certificate)
    return { status: 'QSM-dynamic-home-access-proof-withheld' as const, scope, certificate: null };
  const total = r.access.operations.reduce((s, x) => s + x.operands.length, 0),
    moves = r.steps.reduce((s, x) => s + x.movesBefore.length, 0),
    work =
      BigInt(total + moves + 1) *
      BigInt(total + moves + r.sites.length + r.access.objectIds.length + 1);
  if (work > BigInt(r.maximumWork))
    return { status: 'QSM-dynamic-home-declared-work-withheld' as const, scope, certificate: null };
  const dataCounts = new Map(r.sites.map((x) => [x.id, 0])),
    live = new Map<string, { identity: QsmAuxiliaryIdentity; lastUse: number }>(),
    key = (objectId: string, site: string) => JSON.stringify([objectId, site]),
    peak = new Map(r.sites.map((x) => [x.id, { data: 0, auxiliary: 0, total: 0 }])),
    rowsById = new Map(accessReplay.certificate.rows.map((x) => [x.id, x])),
    done = new Set<string>(),
    trace = [],
    finalRetirements: QsmDynamicHomeEvent[] = [];
  let movesPaid = 0,
    catPaid = 0,
    reused = 0,
    reads = 0;
  for (const h of homes.values()) dataCounts.set(h, dataCounts.get(h)! + 1);
  const atSite = (site: string) =>
      [...live.entries()].filter(([, x]) => x.identity.destinationSiteId === site),
    update = (site: string) => {
      const d = dataCounts.get(site)!,
        a = atSite(site).length,
        old = peak.get(site)!;
      peak.set(site, {
        data: Math.max(d, old.data),
        auxiliary: Math.max(a, old.auxiliary),
        total: Math.max(d + a, old.total),
      });
    };
  for (const s of r.sites) {
    if (
      dataCounts.get(s.id)! > s.maximumDataQubits ||
      dataCounts.get(s.id)! > s.maximumTotalResidentQubits
    )
      return {
        status: 'QSM-dynamic-home-initial-resident-capacity-withheld' as const,
        scope,
        certificate: null,
      };
    update(s.id);
  }
  for (const [i, step] of r.steps.entries()) {
    const row = rowsById.get(step.operationId)!,
      site = step.executionSiteId,
      resources = sites.get(site)!,
      events: QsmDynamicHomeEvent[] = [];
    if (row.predecessorIds.some((x) => !done.has(x)))
      return {
        status: 'QSM-dynamic-home-conflicting-order-withheld' as const,
        scope,
        certificate: null,
      };
    const retire = (
        k: string,
        reason: 'before-data-move' | 'before-exclusive-write' | 'destination-capacity',
      ) => {
        const entry = live.get(k)!;
        events.push({ action: 'retire', auxiliary: entry.identity, reason });
        live.delete(k);
      },
      evict = (protectedKeys: Set<string>) => {
        const eligible = atSite(site)
          .filter(([k]) => !protectedKeys.has(k))
          .sort((a, b) => a[1].lastUse - b[1].lastUse || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        if (!eligible.length) return false;
        retire(eligible[0]![0], 'destination-capacity');
        return true;
      };
    for (const m of step.movesBefore) {
      const source = homes.get(m.objectId)!;
      if (source === site || !links.has(link(source, site)))
        return {
          status: 'QSM-dynamic-home-invalid-direct-move-withheld' as const,
          scope,
          certificate: null,
        };
      for (const [k, v] of live)
        if (v.identity.objectId === m.objectId) retire(k, 'before-data-move');
      if (dataCounts.get(site)! >= resources.maximumDataQubits)
        return {
          status: 'QSM-dynamic-home-destination-data-capacity-withheld' as const,
          scope,
          certificate: null,
        };
      while (dataCounts.get(site)! + atSite(site).length >= resources.maximumTotalResidentQubits)
        if (!evict(new Set()))
          return {
            status: 'QSM-dynamic-home-destination-total-capacity-withheld' as const,
            scope,
            certificate: null,
          };
      homes.set(m.objectId, site);
      dataCounts.set(source, dataCounts.get(source)! - 1);
      dataCounts.set(site, dataCounts.get(site)! + 1);
      events.push({
        action: 'move',
        objectId: m.objectId,
        sourceSiteId: source,
        destinationSiteId: site,
      });
      movesPaid++;
      update(site);
    }
    const exclusive = new Set(
      row.accesses.filter((x) => x.mode === 'write-like').map((x) => x.objectId),
    );
    if ([...exclusive].some((x) => homes.get(x) !== site))
      return {
        status: 'QSM-dynamic-home-remote-exclusive-access-withheld' as const,
        scope,
        certificate: null,
      };
    for (const [k, v] of live)
      if (exclusive.has(v.identity.objectId)) retire(k, 'before-exclusive-write');
    const required = row.accesses
      .filter((x) => homes.get(x.objectId) !== site)
      .map((x) => ({
        objectId: x.objectId,
        homeSiteId: homes.get(x.objectId)!,
        destinationSiteId: site,
      }));
    if (required.some((x) => !links.has(link(x.homeSiteId, site))))
      return {
        status: 'QSM-dynamic-home-missing-direct-link-withheld' as const,
        scope,
        certificate: null,
      };
    if (
      required.length > resources.maximumLiveDestinationAuxiliaries ||
      required.length + dataCounts.get(site)! > resources.maximumTotalResidentQubits
    )
      return {
        status: 'QSM-dynamic-home-destination-auxiliary-capacity-withheld' as const,
        scope,
        certificate: null,
      };
    const protect = new Set(required.map((x) => key(x.objectId, site)));
    for (const x of required) {
      const k = key(x.objectId, site),
        old = live.get(k);
      reads++;
      if (old) {
        reused++;
        old.lastUse = i;
        continue;
      }
      while (
        atSite(site).length >= resources.maximumLiveDestinationAuxiliaries ||
        dataCounts.get(site)! + atSite(site).length >= resources.maximumTotalResidentQubits
      )
        if (!evict(protect))
          return {
            status: 'QSM-dynamic-home-destination-auxiliary-capacity-withheld' as const,
            scope,
            certificate: null,
          };
      live.set(k, { identity: x, lastUse: i });
      events.push({ action: 'create', auxiliary: x, reason: 'remote-read' });
      catPaid++;
      update(site);
    }
    trace.push({
      operationId: step.operationId,
      executionSiteId: site,
      eventsBefore: events,
      requiredRemoteAuxiliaries: required,
    });
    done.add(step.operationId);
  }
  for (const x of live.values())
    finalRetirements.push({ action: 'retire', auxiliary: x.identity, reason: 'end-of-program' });
  const certificate = {
    access,
    accessReplay,
    trace,
    finalRetirements,
    finalObjectHomes: r.access.objectIds.map((objectId) => ({
      objectId,
      siteId: homes.get(objectId)!,
    })),
    idealTeledataBellPairs: movesPaid,
    idealCatBellPairs: catPaid,
    totalIdealDirectBellPairs: movesPaid + catPaid,
    remoteReadAccesses: reads,
    reusedRemoteReadAccesses: reused,
    peakResidentQubits: r.sites.map((s) => ({ siteId: s.id, ...peak.get(s.id)! })),
    requiredWork: String(work),
    sequentialDeclaredTraceOnly: true as const,
    transientCommunicationMemoryIncluded: false as const,
    globalDynamicPolicyOptimumEstablished: false as const,
    physicalNetworkTimingOrFidelityEstablished: false as const,
    quantumStateCloned: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-QSM-dynamic-home-trace' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
