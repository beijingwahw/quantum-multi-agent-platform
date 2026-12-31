import { createHash } from 'node:crypto';
import {
  compileFiniteQsmAccessDag,
  type FiniteQsmAccessDagRequest,
} from './finite-qsm-access-dag.js';
import { verifyFiniteQsmAccessDag } from './finite-qsm-access-dag-replay.js';
export interface FiniteQsmFixedSiteAuxiliaryPlanRequest {
  readonly access: FiniteQsmAccessDagRequest;
  readonly objectHomes: ReadonlyArray<{
    readonly objectId: string;
    readonly siteId: string;
  }>;
  readonly sites: ReadonlyArray<{
    readonly id: string;
    readonly maximumLiveDestinationAuxiliaries: number;
  }>;
  readonly directBellLinks: ReadonlyArray<{
    readonly a: string;
    readonly b: string;
  }>;
  readonly executionOrder: readonly string[];
  readonly operationSites: ReadonlyArray<{
    readonly operationId: string;
    readonly siteId: string;
  }>;
  readonly maximumPlannerWork: number;
}
export interface QsmAuxiliaryIdentity {
  readonly objectId: string;
  readonly homeSiteId: string;
  readonly destinationSiteId: string;
}
export type QsmAuxiliaryEvent = {
  readonly action: 'create' | 'retire';
  readonly auxiliary: QsmAuxiliaryIdentity;
  readonly reason:
    'remote-read' | 'before-exclusive-write' | 'destination-capacity' | 'end-of-program';
};
/** Fixed homes/direct links, sequential event trace. A cat auxiliary is a
 * basis-correlated representation, not a clone. We count one declared
 * ideal Bell pair per creation; no physical timing, fidelity or source
 * communication-memory guarantee is asserted. */
export function compileFiniteQsmFixedSiteAuxiliaryPlan(
  input: FiniteQsmFixedSiteAuxiliaryPlanRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-QSM-fixed-home-direct-link-ideal-cat-auxiliary-trace' as const,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumPlannerWork, 1, 100000000) ||
    r.sites.length > 1000 ||
    r.directBellLinks.length > 100000 ||
    r.sites.some((x) => !id(x.id) || !safe(x.maximumLiveDestinationAuxiliaries, 0, 10000))
  )
    throw new RangeError('Invalid QSM fixed site population or work cap');
  const sites = new Map(r.sites.map((x) => [x.id, x.maximumLiveDestinationAuxiliaries])),
    homes = new Map(r.objectHomes.map((x) => [x.objectId, x.siteId])),
    opSites = new Map(r.operationSites.map((x) => [x.operationId, x.siteId])),
    ops = new Map(r.access.operations.map((x) => [x.id, x])),
    linkKey = (a: string, b: string) => JSON.stringify([a, b].sort()),
    links = new Set(r.directBellLinks.map((x) => linkKey(x.a, x.b)));
  if (
    sites.size !== r.sites.length ||
    homes.size !== r.objectHomes.length ||
    homes.size !== r.access.objectIds.length ||
    r.access.objectIds.some((x) => !sites.has(homes.get(x) ?? '')) ||
    opSites.size !== r.operationSites.length ||
    opSites.size !== ops.size ||
    [...ops.keys()].some((x) => !sites.has(opSites.get(x) ?? '')) ||
    links.size !== r.directBellLinks.length ||
    r.directBellLinks.some((x) => x.a === x.b || !sites.has(x.a) || !sites.has(x.b)) ||
    new Set(r.executionOrder).size !== ops.size ||
    r.executionOrder.length !== ops.size ||
    r.executionOrder.some((x) => !ops.has(x))
  )
    throw new RangeError('Original QSM sites, homes, links or execution order invalid');
  const access = compileFiniteQsmAccessDag(r.access),
    accessReplay = verifyFiniteQsmAccessDag(r.access, access);
  if (!accessReplay.certificate)
    return {
      status: 'QSM-fixed-site-access-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const totalOperands = r.access.operations.reduce((s, op) => s + op.operands.length, 0),
    work =
      BigInt(totalOperands + 1) *
      BigInt(totalOperands + r.sites.length + r.access.operations.length + 1);
  if (work > BigInt(r.maximumPlannerWork))
    return {
      status: 'QSM-fixed-site-declared-work-withheld' as const,
      scope,
      certificate: null,
    };
  const rowsById = new Map(accessReplay.certificate.rows.map((x) => [x.id, x])),
    done = new Set<string>(),
    key = (x: QsmAuxiliaryIdentity) => JSON.stringify([x.objectId, x.destinationSiteId]),
    live = new Map<string, { identity: QsmAuxiliaryIdentity; lastUse: number }>(),
    peak = new Map<string, number>(r.sites.map((x) => [x.id, 0])),
    steps = [],
    retirements: QsmAuxiliaryEvent[] = [];
  let bellPairs = 0,
    remoteReads = 0,
    reusedRemoteReads = 0;
  for (const [i, operationId] of r.executionOrder.entries()) {
    const row = rowsById.get(operationId)!,
      siteId = opSites.get(operationId)!,
      eventsBefore: QsmAuxiliaryEvent[] = [],
      remote = row.accesses.filter((x) => homes.get(x.objectId) !== siteId);
    if (row.predecessorIds.some((x) => !done.has(x)))
      return {
        status: 'QSM-fixed-site-conflicting-order-withheld' as const,
        scope,
        certificate: null,
      };
    if (remote.some((x) => x.mode === 'write-like'))
      return {
        status: 'QSM-fixed-site-remote-exclusive-access-withheld' as const,
        scope,
        certificate: null,
      };
    const required = remote.map((x) => ({
      objectId: x.objectId,
      homeSiteId: homes.get(x.objectId)!,
      destinationSiteId: siteId,
    }));
    if (required.some((x) => !links.has(linkKey(x.homeSiteId, x.destinationSiteId))))
      return {
        status: 'QSM-fixed-site-missing-direct-link-withheld' as const,
        scope,
        certificate: null,
      };
    if (required.length > sites.get(siteId)!)
      return {
        status: 'QSM-fixed-site-destination-capacity-withheld' as const,
        scope,
        certificate: null,
      };
    const retire = (k: string, reason: QsmAuxiliaryEvent['reason']) => {
      const old = live.get(k)!;
      eventsBefore.push({ action: 'retire', auxiliary: old.identity, reason });
      live.delete(k);
    };
    const exclusive = new Set(
      row.accesses.filter((x) => x.mode === 'write-like').map((x) => x.objectId),
    );
    for (const [k, v] of live)
      if (exclusive.has(v.identity.objectId)) retire(k, 'before-exclusive-write');
    const protectedKeys = new Set(required.map(key));
    for (const x of required) {
      const k = key(x),
        old = live.get(k);
      remoteReads++;
      if (old) {
        reusedRemoteReads++;
        old.lastUse = i;
        continue;
      }
      const atDestination = [...live].filter(([, v]) => v.identity.destinationSiteId === siteId);
      if (atDestination.length >= sites.get(siteId)!) {
        const eligible = atDestination
          .filter(([oldKey]) => !protectedKeys.has(oldKey))
          .sort((a, b) => a[1].lastUse - b[1].lastUse || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        if (!eligible.length)
          return {
            status: 'QSM-fixed-site-destination-capacity-withheld' as const,
            scope,
            certificate: null,
          };
        retire(eligible[0]![0], 'destination-capacity');
      }
      live.set(k, { identity: x, lastUse: i });
      eventsBefore.push({
        action: 'create',
        auxiliary: x,
        reason: 'remote-read',
      });
      bellPairs++;
      peak.set(
        siteId,
        Math.max(
          peak.get(siteId)!,
          [...live.values()].filter((v) => v.identity.destinationSiteId === siteId).length,
        ),
      );
    }
    steps.push({
      operationId,
      siteId,
      eventsBefore,
      requiredRemoteAuxiliaries: required,
    });
    done.add(operationId);
  }
  for (const x of live.values())
    retirements.push({
      action: 'retire',
      auxiliary: x.identity,
      reason: 'end-of-program',
    });
  const certificate = {
    access,
    accessReplay,
    steps,
    finalRetirements: retirements,
    idealDirectBellPairs: bellPairs,
    remoteReadAccesses: remoteReads,
    reusedRemoteReadAccesses: reusedRemoteReads,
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
  };
  return {
    status: 'compiled-declared-QSM-fixed-site-auxiliary-plan' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
