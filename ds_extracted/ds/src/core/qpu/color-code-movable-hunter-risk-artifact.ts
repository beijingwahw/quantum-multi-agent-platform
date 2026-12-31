import { createHash } from 'node:crypto';
import type { ColorCodeMovableTimeOptimalProgramRequest } from '../../research/color-code-movable-time-optimal-program.js';
import {
  buildColorCodeEdgeRiskLedger,
  type ColorCodeEdgeRiskBound,
} from '../../research/color-code-edge-risk-ledger.js';
import {
  certifyHunterEventUnionBound,
  type HunterEventUnionBoundRequest,
} from '../../research/hunter-event-union-bound.js';
import { verifyHunterEventUnionBound } from '../../research/hunter-event-union-bound-replay.js';
import {
  verifyColorCodeMovableTimePlanningArtifact,
  type ColorCodeMovableTimePlanningArtifactReport,
} from './color-code-movable-time-planning-artifact-replay.js';
export interface ColorCodeMovableFixedRouteRiskRequest {
  readonly route: ColorCodeMovableTimeOptimalProgramRequest;
  readonly routeProof: ColorCodeMovableTimePlanningArtifactReport;
  readonly denominator: number;
  readonly edgeBounds: readonly ColorCodeEdgeRiskBound[];
}
export interface ColorCodeMovableHunterRiskArtifactRequest extends ColorCodeMovableFixedRouteRiskRequest {
  readonly jointEvidence: Omit<HunterEventUnionBoundRequest, 'events' | 'denominator'> & {
    readonly routeArtifactDigest: string;
  };
}
/** Independently admit original route proof and enumerate event identities
 * by actual layer, gate, parity, physical phase, edge occurrence and direction. */
export function describeColorCodeMovableFixedRouteRisk(
  input: ColorCodeMovableFixedRouteRiskRequest,
) {
  const r = structuredClone(input),
    v = verifyColorCodeMovableTimePlanningArtifact(r.route, r.routeProof);
  if (!v.certificate || !r.routeProof.certificate)
    return { status: 'color-code-fixed-route-proof-withheld' as const, certificate: null };
  const s = r.routeProof.certificate.scheduleProof.certificate;
  if (Object.is(s, null))
    return { status: 'color-code-fixed-route-proof-withheld' as const, certificate: null };
  buildColorCodeEdgeRiskLedger(r.route.program.edges, r.edgeBounds, r.denominator);
  const key = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]),
    bounds = new Map(r.edgeBounds.map((x) => [key(x.edge[0], x.edge[1]), x])),
    events = [];
  for (const layer of s.layers)
    for (const gate of layer.gates) {
      for (const [path, parity, phase] of [
        [gate.controlPath, 'ZZ', gate.controlPhase],
        [gate.targetPath, 'XX', 1 - gate.controlPhase],
      ] as const) {
        for (let i = 1; i < path.length; i++) {
          const from = path[i - 1]!,
            to = path[i]!,
            edge = bounds.get(key(from, to))!;
          events.push({
            id: JSON.stringify([layer.layer, gate.id, parity, phase, i - 1, from, to]),
            layer: layer.layer,
            gateId: gate.id,
            parity,
            phase,
            occurrence: i - 1,
            from,
            to,
            marginalUpperUnits: parity === 'XX' ? edge.xxUpperUnits : edge.zzUpperUnits,
          });
        }
      }
    }
  return {
    status: 'described-verified-color-code-fixed-route-event-census' as const,
    certificate: {
      routeArtifactDigest: r.routeProof.certificate.artifactDigest,
      events,
      hardwareExecuted: false as const,
    },
  };
}
/** Apply joint-evidence Hunter risk only to the fixed replayed route; never
 * alter the original Boole route search or its admissibility labels. */
export function compileColorCodeMovableHunterRiskArtifact(
  input: ColorCodeMovableHunterRiskArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-fixed-movable-color-code-route-Hunter-risk-artifact' as const,
    manifest = describeColorCodeMovableFixedRouteRisk(r);
  if (manifest.certificate?.routeArtifactDigest !== r.jointEvidence.routeArtifactDigest)
    return {
      status: 'color-code-Hunter-route-binding-withheld' as const,
      scope,
      certificate: null,
    };
  const { routeArtifactDigest: boundDigest, ...joint } = r.jointEvidence,
    request = {
      ...joint,
      denominator: r.denominator,
      events: manifest.certificate.events.map((x) => ({
        id: x.id,
        marginalUpperUnits: x.marginalUpperUnits,
      })),
    },
    proof = certifyHunterEventUnionBound(request),
    replay = verifyHunterEventUnionBound(request, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'color-code-Hunter-joint-risk-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const digest = createHash('sha256')
    .update(JSON.stringify([boundDigest, manifest.certificate, request, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-fixed-color-code-Hunter-risk-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      eventManifest: manifest.certificate,
      hunterProof: proof,
      independentHunterReplay: replay,
      booleUpperUnits: proof.certificate.booleUpperUnits,
      hunterUpperUnits: replay.certificate.hunterUpperUnits,
      targetEstablished: replay.certificate.targetEstablished,
      globalRiskConstrainedRouteOptimalityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
