import { createHash } from 'node:crypto';
import {
  optimizeGkpWeylUnequalShotPlan,
  type GkpWeylUnequalShotPlanRequest,
} from '../../research/gkp-weyl-unequal-shot-plan.js';
import { verifyGkpWeylUnequalShotPlan } from '../../research/gkp-weyl-unequal-shot-plan-replay.js';
import { certifyGkpWeylShotConfidence } from '../../research/gkp-weyl-shot-confidence.js';
import { verifyGkpWeylShotConfidence } from '../../research/gkp-weyl-shot-confidence-replay.js';
import type { GkpWeylShotRequest } from '../../research/gkp-weyl-shot-witness.js';
export interface GkpWeylShotAdmissionArtifactRequest {
  readonly plan: GkpWeylUnequalShotPlanRequest;
  readonly observed?: GkpWeylShotRequest;
}
/** Bind prospective minimum-cost counts to optional actual supplied shot
 * records. A plan alone never establishes entanglement; observations must
 * match both planned sample counts/radii and calibration failure budget. */
export function compileGkpWeylShotAdmissionArtifact(input: GkpWeylShotAdmissionArtifactRequest) {
  const r = structuredClone(input),
    scope = 'verified-GKP-Weyl-shot-plan-and-optional-supplied-observation-admission' as const,
    proof = optimizeGkpWeylUnequalShotPlan(r.plan),
    replay = verifyGkpWeylUnequalShotPlan(r.plan, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'GKP-Weyl-core-shot-plan-withheld' as const, scope, certificate: null };
  const c = proof.certificate,
    shots = r.observed,
    compatible = (
      g: GkpWeylShotRequest['first'],
      plan: GkpWeylUnequalShotPlanRequest['first'],
      count: number,
    ) =>
      g.samples.length === count &&
      BigInt(g.samplingRadiusNumerator) * BigInt(plan.radiusDenominator) ===
        BigInt(plan.radiusNumerator) * BigInt(g.samplingRadiusDenominator);
  let observationProof: ReturnType<typeof certifyGkpWeylShotConfidence> | null = null,
    observationReplay: ReturnType<typeof verifyGkpWeylShotConfidence> | null = null;
  if (shots) {
    if (
      !compatible(shots.first, r.plan.first, c.firstShots) ||
      !compatible(shots.second, r.plan.second, c.secondShots)
    )
      return {
        status: 'GKP-Weyl-core-observed-shot-plan-mismatch' as const,
        scope,
        certificate: null,
      };
    const a = shots.thetaAOverPi,
      b = shots.thetaBOverPi,
      numerator =
        BigInt(a.failureNumerator) * BigInt(b.failureDenominator) +
        BigInt(b.failureNumerator) * BigInt(a.failureDenominator),
      denominator = BigInt(a.failureDenominator) * BigInt(b.failureDenominator);
    if (
      denominator <= 0n ||
      numerator < 0n ||
      numerator * 1000000000n > BigInt(r.plan.calibrationFailureNumerator) * denominator
    )
      return {
        status: 'GKP-Weyl-core-calibration-confidence-mismatch' as const,
        scope,
        certificate: null,
      };
    const request = { shots, exponentialRationalPower: r.plan.exponentialRationalPower };
    observationProof = certifyGkpWeylShotConfidence(request);
    observationReplay = verifyGkpWeylShotConfidence(request, observationProof);
    if (!observationReplay.certificate)
      return {
        status: 'GKP-Weyl-core-observation-proof-withheld' as const,
        scope,
        certificate: null,
      };
  }
  const decision =
      observationReplay === null
        ? ('prospective-plan-only' as const)
        : observationReplay.certificate.entanglementCertified
          ? ('conditional-observed-entanglement-certified' as const)
          : ('observed-witness-not-certified' as const),
    digest = createHash('sha256')
      .update(
        JSON.stringify([r, replay.certificate, observationReplay?.certificate ?? null, decision]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-GKP-Weyl-shot-admission-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      planProof: proof,
      independentPlanReplay: replay,
      observationProof,
      independentObservationReplay: observationReplay,
      decision,
      physicalMeasurementAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
