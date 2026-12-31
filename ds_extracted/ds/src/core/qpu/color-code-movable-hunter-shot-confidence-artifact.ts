import { createHash } from 'node:crypto';
import {
  certifyHunterJointShotConfidence,
  type HunterJointShotConfidenceRequest,
} from '../../research/hunter-joint-shot-confidence.js';
import { verifyHunterJointShotConfidence } from '../../research/hunter-joint-shot-confidence-replay.js';
import {
  describeColorCodeMovableFixedRouteRisk,
  type ColorCodeMovableFixedRouteRiskRequest,
} from './color-code-movable-hunter-risk-artifact.js';
export interface ColorCodeMovableHunterShotConfidenceArtifactRequest extends ColorCodeMovableFixedRouteRiskRequest {
  readonly jointShots: Omit<HunterJointShotConfidenceRequest, 'eventIds'> & {
    readonly routeArtifactDigest: string;
  };
}
/** Bind simultaneous joint-shot confidence evidence to every distinct
 * occurrence in a fixed independently verified color-code route. Separate
 * declared original edge Boole bounds from statistically estimated bounds. */
export function compileColorCodeMovableHunterShotConfidenceArtifact(
  input: ColorCodeMovableHunterShotConfidenceArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-fixed-movable-color-code-route-conditional-Hunter-shot-confidence' as const,
    manifest = describeColorCodeMovableFixedRouteRisk(r);
  if (
    manifest.certificate?.routeArtifactDigest !== r.jointShots.routeArtifactDigest ||
    r.denominator !== 2 ** r.jointShots.gridBits
  )
    return {
      status: 'color-code-Hunter-shot-route-binding-withheld' as const,
      scope,
      certificate: null,
    };
  const { routeArtifactDigest, ...shotModel } = r.jointShots,
    req = { ...shotModel, eventIds: manifest.certificate.events.map((x) => x.id) },
    proof = certifyHunterJointShotConfidence(req),
    replay = verifyHunterJointShotConfidence(req, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'color-code-Hunter-shot-confidence-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const originalBoole = Math.min(
      r.denominator,
      manifest.certificate.events.reduce((sum, x) => sum + x.marginalUpperUnits, 0),
    ),
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          routeArtifactDigest,
          manifest.certificate,
          req,
          replay.certificate,
          originalBoole,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-fixed-color-code-Hunter-shot-confidence-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      eventManifest: manifest.certificate,
      confidenceProof: proof,
      independentConfidenceReplay: replay,
      originalDeclaredBooleUpperUnits: originalBoole,
      shotConfidenceBooleUpperUnits: proof.certificate.booleUpperUnits,
      shotConfidenceHunterUpperUnits: replay.certificate.hunterUpperUnits,
      conditionalJointConfidenceLower: replay.certificate.simultaneousConfidenceLower,
      conditionalTargetEstablished: replay.certificate.targetEstablished,
      globalRouteOptimalityEstablished: false as const,
      physicalShotProvenanceAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
