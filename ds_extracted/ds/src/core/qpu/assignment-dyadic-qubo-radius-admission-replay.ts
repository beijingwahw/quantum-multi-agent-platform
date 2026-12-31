import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import { verifyAssignmentDyadicQuboRobustRadius } from '../../research/assignment-dyadic-qubo-robust-radius-replay.js';
import type {
  AssignmentDyadicQuboRadiusAdmissionRequest,
  compileAssignmentDyadicQuboRadiusAdmission,
} from './assignment-dyadic-qubo-radius-admission.js';
export type AssignmentDyadicQuboRadiusAdmissionReport = ReturnType<
  typeof compileAssignmentDyadicQuboRadiusAdmission
>;
/** Independently replay the exact coefficient radius and nominal actual
 * compiled host evidence; enforce strict threshold admission and digest. */
export function verifyAssignmentDyadicQuboRadiusAdmission(
  input: AssignmentDyadicQuboRadiusAdmissionRequest,
  claimed: AssignmentDyadicQuboRadiusAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isFinite(r.requiredAbsoluteCoefficientRadius) ||
    r.requiredAbsoluteCoefficientRadius < 0 ||
    r.requiredAbsoluteCoefficientRadius > 1e12
  )
    throw new RangeError('Invalid QUBO radius replay threshold');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyAssignmentDyadicQuboRobustRadius(r.radius, c.radiusProof),
    radius = c.radiusProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(radius, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentRadiusReplay)
  )
    return mismatch('exact actual coefficient radius proof differs');
  const compiled = radius.actualCompiledProof.certificate,
    requested = exactBinary64Units(r.requiredAbsoluteCoefficientRadius),
    ceiling = v.certificate.strictRadiusCeilingUnits,
    radiusEstablished =
      ceiling === null || BigInt(ceiling.numerator) - requested * BigInt(ceiling.denominator) > 0n,
    nominal = compiled.admission === 'admitted-actual-compiled-host-priorities',
    admitted = nominal && radiusEstablished,
    plan = admitted
      ? {
          roundedQubo: compiled.actualRoundedQubo,
          method: compiled.evaluationMethod,
          penaltyOneHot: compiled.calibratedPenaltyOneHot,
          penaltyCapacity: compiled.calibratedPenaltyCapacity,
        }
      : null,
    digest = createHash('sha256')
      .update(
        JSON.stringify([r.radius.mode, String(requested), v.certificate, plan, compiled.admission]),
      )
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.requestedRadiusUnits,
      c.strictRadiusCeilingUnits,
      c.declaredRadiusEstablished,
      c.nominalActualCompiledHostAdmitted,
      c.decision,
      c.plan,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-assignment-QUBO-radius-admission',
      'verified-actual-assignment-QUBO-declared-radius-host-admission',
      digest,
      String(requested),
      ceiling,
      radiusEstablished,
      nominal,
      admitted ? 'admitted-declared-QUBO-radius-host-plan' : 'withhold-declared-radius-host-plan',
      plan,
      false,
    ])
  )
    return mismatch('strict actual coefficient radius admission or host plan differs');
  return {
    status: 'verified-assignment-QUBO-radius-admission' as const,
    certificate: {
      artifactDigest: digest,
      declaredRadiusEstablished: radiusEstablished,
      plan,
      hardwareExecuted: false as const,
    },
  };
}
