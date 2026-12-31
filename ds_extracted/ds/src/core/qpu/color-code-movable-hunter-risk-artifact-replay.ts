import { createHash } from 'node:crypto';
import { buildColorCodeEdgeRiskLedger } from '../../research/color-code-edge-risk-ledger.js';
import { verifyHunterEventUnionBound } from '../../research/hunter-event-union-bound-replay.js';
import { verifyColorCodeMovableTimePlanningArtifact } from './color-code-movable-time-planning-artifact-replay.js';
import type {
  ColorCodeMovableHunterRiskArtifactRequest,
  ColorCodeMovableFixedRouteRiskRequest,
  compileColorCodeMovableHunterRiskArtifact,
} from './color-code-movable-hunter-risk-artifact.js';
export type ColorCodeMovableHunterRiskArtifactReport = ReturnType<
  typeof compileColorCodeMovableHunterRiskArtifact
>;
/** Independent fixed-route event manifest shared by exact and statistical risk replays. */
export function replayColorCodeMovableFixedRouteRisk(input: ColorCodeMovableFixedRouteRiskRequest) {
  const r = structuredClone(input);
  const v = verifyColorCodeMovableTimePlanningArtifact(r.route, r.routeProof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!v.certificate || !r.routeProof.certificate)
    return mismatch('joint evidence is not bound to verified fixed route');
  const s = r.routeProof.certificate.scheduleProof.certificate;
  if (Object.is(s, null)) return mismatch('fixed route schedule unavailable');
  buildColorCodeEdgeRiskLedger(r.route.program.edges, r.edgeBounds, r.denominator);
  const events = [];
  for (const row of s.layers)
    for (const g of row.gates) {
      const paths = [
        { parity: 'ZZ' as const, phase: g.controlPhase, path: g.controlPath },
        { parity: 'XX' as const, phase: 1 - g.controlPhase, path: g.targetPath },
      ];
      for (const x of paths)
        for (let i = 0; i + 1 < x.path.length; i++) {
          const from = x.path[i]!,
            to = x.path[i + 1]!,
            edge = r.edgeBounds.find(
              (y) =>
                (y.edge[0] === from && y.edge[1] === to) ||
                (y.edge[1] === from && y.edge[0] === to),
            );
          if (!edge) return mismatch('route event edge not covered by marginal ledger');
          events.push({
            id: JSON.stringify([row.layer, g.id, x.parity, x.phase, i, from, to]),
            layer: row.layer,
            gateId: g.id,
            parity: x.parity,
            phase: x.phase,
            occurrence: i,
            from,
            to,
            marginalUpperUnits: x.parity === 'XX' ? edge.xxUpperUnits : edge.zzUpperUnits,
          });
        }
    }
  return {
    status: 'verified-color-code-fixed-route-event-census' as const,
    certificate: {
      routeArtifactDigest: r.routeProof.certificate.artifactDigest,
      events,
      hardwareExecuted: false as const,
    },
  };
}
/** Rebuild the exact ordered route event manifest from the independently
 * verified route proof, and authenticate the joint tree bound without
 * modifying or reusing the original Boole optimization state. */
export function verifyColorCodeMovableHunterRiskArtifact(
  input: ColorCodeMovableHunterRiskArtifactRequest,
  claimed: ColorCodeMovableHunterRiskArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    independent = replayColorCodeMovableFixedRouteRisk(r),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (independent.certificate?.routeArtifactDigest !== r.jointEvidence.routeArtifactDigest)
    return mismatch('joint evidence is not bound to verified fixed route');
  const manifest = independent.certificate,
    { routeArtifactDigest: boundDigest, ...joint } = r.jointEvidence,
    request = {
      ...joint,
      denominator: r.denominator,
      events: manifest.events.map((x) => ({ id: x.id, marginalUpperUnits: x.marginalUpperUnits })),
    },
    replay = verifyHunterEventUnionBound(request, c.hunterProof);
  if (!replay.certificate || Object.is(c.hunterProof.certificate, null))
    return mismatch('independent joint tree bound withheld');
  const digest = createHash('sha256')
    .update(JSON.stringify([boundDigest, manifest, request, replay.certificate]))
    .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.eventManifest,
      c.independentHunterReplay,
      c.booleUpperUnits,
      c.hunterUpperUnits,
      c.targetEstablished,
      c.globalRiskConstrainedRouteOptimalityEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-fixed-color-code-Hunter-risk-artifact',
      'verified-fixed-movable-color-code-route-Hunter-risk-artifact',
      digest,
      manifest,
      replay,
      c.hunterProof.certificate.booleUpperUnits,
      replay.certificate.hunterUpperUnits,
      replay.certificate.targetEstablished,
      false,
      false,
    ])
  )
    return mismatch('fixed route event manifest, tree bound or scope differs');
  return {
    status: 'verified-fixed-color-code-Hunter-risk-artifact' as const,
    certificate: {
      artifactDigest: digest,
      hunterUpperUnits: replay.certificate.hunterUpperUnits,
      targetEstablished: replay.certificate.targetEstablished,
      hardwareExecuted: false as const,
    },
  };
}
