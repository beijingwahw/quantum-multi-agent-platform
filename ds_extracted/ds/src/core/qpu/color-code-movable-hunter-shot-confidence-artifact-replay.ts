import { createHash } from 'node:crypto';
import { verifyHunterJointShotConfidence } from '../../research/hunter-joint-shot-confidence-replay.js';
import { replayColorCodeMovableFixedRouteRisk } from './color-code-movable-hunter-risk-artifact-replay.js';
import type {
  ColorCodeMovableHunterShotConfidenceArtifactRequest,
  compileColorCodeMovableHunterShotConfidenceArtifact,
} from './color-code-movable-hunter-shot-confidence-artifact.js';
export type ColorCodeMovableHunterShotConfidenceArtifactReport = ReturnType<
  typeof compileColorCodeMovableHunterShotConfidenceArtifact
>;
/** Use independently reconstructed fixed-route event identities and joint
 * statistical endpoint replay; original declared Boole risk remains separate. */
export function verifyColorCodeMovableHunterShotConfidenceArtifact(
  input: ColorCodeMovableHunterShotConfidenceArtifactRequest,
  claimed: ColorCodeMovableHunterShotConfidenceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    manifest = replayColorCodeMovableFixedRouteRisk(r),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    manifest.certificate?.routeArtifactDigest !== r.jointShots.routeArtifactDigest ||
    r.denominator !== 2 ** r.jointShots.gridBits
  )
    return mismatch('fixed route identity or statistical denominator differs');
  const { routeArtifactDigest, ...shotModel } = r.jointShots,
    request = { ...shotModel, eventIds: manifest.certificate.events.map((x) => x.id) },
    v = verifyHunterJointShotConfidence(request, c.confidenceProof);
  if (!v.certificate || Object.is(c.confidenceProof.certificate, null))
    return mismatch('independent statistical tree confidence withheld');
  const originalBoole = Math.min(
      r.denominator,
      manifest.certificate.events.reduce((sum, x) => sum + x.marginalUpperUnits, 0),
    ),
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          routeArtifactDigest,
          manifest.certificate,
          request,
          v.certificate,
          originalBoole,
        ]),
      )
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.eventManifest,
      c.independentConfidenceReplay,
      c.originalDeclaredBooleUpperUnits,
      c.shotConfidenceBooleUpperUnits,
      c.shotConfidenceHunterUpperUnits,
      c.conditionalJointConfidenceLower,
      c.conditionalTargetEstablished,
      c.globalRouteOptimalityEstablished,
      c.physicalShotProvenanceAuthenticated,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-fixed-color-code-Hunter-shot-confidence-artifact',
      'verified-fixed-movable-color-code-route-conditional-Hunter-shot-confidence',
      digest,
      manifest.certificate,
      v,
      originalBoole,
      c.confidenceProof.certificate.booleUpperUnits,
      v.certificate.hunterUpperUnits,
      v.certificate.simultaneousConfidenceLower,
      v.certificate.targetEstablished,
      false,
      false,
      false,
    ])
  )
    return mismatch('fixed route statistical risk bracket or digest differs');
  return {
    status: 'verified-fixed-color-code-Hunter-shot-confidence-artifact' as const,
    certificate: {
      artifactDigest: digest,
      conditionalTargetEstablished: v.certificate.targetEstablished,
      hardwareExecuted: false as const,
    },
  };
}
