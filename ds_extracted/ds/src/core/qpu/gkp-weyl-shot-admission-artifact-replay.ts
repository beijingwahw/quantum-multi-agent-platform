import { createHash } from 'node:crypto';
import { verifyGkpWeylUnequalShotPlan } from '../../research/gkp-weyl-unequal-shot-plan-replay.js';
import { verifyGkpWeylShotConfidence } from '../../research/gkp-weyl-shot-confidence-replay.js';
import type {
  GkpWeylShotAdmissionArtifactRequest,
  compileGkpWeylShotAdmissionArtifact,
} from './gkp-weyl-shot-admission-artifact.js';
export type GkpWeylShotAdmissionArtifactReport = ReturnType<
  typeof compileGkpWeylShotAdmissionArtifact
>;
/** Independently replay shot allocation and supplied statistical witness,
 * including plan count/radius and allocated calibration confidence binding. */
export function verifyGkpWeylShotAdmissionArtifact(
  input: GkpWeylShotAdmissionArtifactRequest,
  claimed: GkpWeylShotAdmissionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyGkpWeylUnequalShotPlan(r.plan, c.planProof),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!v.certificate || JSON.stringify(v) !== JSON.stringify(c.independentPlanReplay))
    return mismatch('prospective minimum shot plan differs');
  let observation: ReturnType<typeof verifyGkpWeylShotConfidence> | null = null;
  if (r.observed) {
    const x = r.observed;
    if (
      !c.observationProof ||
      x.first.samples.length !== v.certificate.firstShots ||
      x.second.samples.length !== v.certificate.secondShots ||
      BigInt(x.first.samplingRadiusNumerator) * BigInt(r.plan.first.radiusDenominator) !==
        BigInt(x.first.samplingRadiusDenominator) * BigInt(r.plan.first.radiusNumerator) ||
      BigInt(x.second.samplingRadiusNumerator) * BigInt(r.plan.second.radiusDenominator) !==
        BigInt(x.second.samplingRadiusDenominator) * BigInt(r.plan.second.radiusNumerator)
    )
      return mismatch('supplied count or radius differs from plan');
    const a = x.thetaAOverPi,
      b = x.thetaBOverPi,
      den = BigInt(a.failureDenominator) * BigInt(b.failureDenominator),
      numerator =
        BigInt(a.failureNumerator) * BigInt(b.failureDenominator) +
        BigInt(b.failureNumerator) * BigInt(a.failureDenominator);
    if (
      den <= 0n ||
      numerator < 0n ||
      numerator * 1000000000n > BigInt(r.plan.calibrationFailureNumerator) * den
    )
      return mismatch('calibration failure budget exceeded');
    observation = verifyGkpWeylShotConfidence(
      { shots: x, exponentialRationalPower: r.plan.exponentialRationalPower },
      c.observationProof,
    );
    if (!observation.certificate) return mismatch('provided observed witness replay fails');
  } else if (c.observationProof !== null)
    return mismatch('prospective plan carries an unauthenticated observation');
  const decision =
      observation === null
        ? 'prospective-plan-only'
        : observation.certificate.entanglementCertified
          ? 'conditional-observed-entanglement-certified'
          : 'observed-witness-not-certified',
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, observation?.certificate ?? null, decision]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.independentObservationReplay,
      c.decision,
      c.physicalMeasurementAuthenticated,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-GKP-Weyl-shot-admission-artifact',
      'verified-GKP-Weyl-shot-plan-and-optional-supplied-observation-admission',
      digest,
      observation,
      decision,
      false,
      false,
    ])
  )
    return mismatch('shot plan observation binding, decision or digest differs');
  return {
    status: 'verified-GKP-Weyl-shot-admission-artifact' as const,
    certificate: { artifactDigest: digest, decision, hardwareExecuted: false as const },
  };
}
