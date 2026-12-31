import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import {
  certifyAssignmentDyadicQuboRobustRadius,
  type AssignmentDyadicQuboRobustRadiusRequest,
} from '../../research/assignment-dyadic-qubo-robust-radius.js';
import { verifyAssignmentDyadicQuboRobustRadius } from '../../research/assignment-dyadic-qubo-robust-radius-replay.js';
export interface AssignmentDyadicQuboRadiusAdmissionRequest {
  readonly radius: AssignmentDyadicQuboRobustRadiusRequest;
  readonly requiredAbsoluteCoefficientRadius: number;
}
/** Explicit opt-in host assignment admission requiring both actual compiled
 * nominal priority evidence and a strict declared coefficient-box margin. */
export function compileAssignmentDyadicQuboRadiusAdmission(
  input: AssignmentDyadicQuboRadiusAdmissionRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-actual-assignment-QUBO-declared-radius-host-admission' as const;
  if (
    !Number.isFinite(r.requiredAbsoluteCoefficientRadius) ||
    r.requiredAbsoluteCoefficientRadius < 0 ||
    r.requiredAbsoluteCoefficientRadius > 1e12
  )
    throw new RangeError('Invalid declared absolute QUBO coefficient radius');
  const proof = certifyAssignmentDyadicQuboRobustRadius(r.radius),
    replay = verifyAssignmentDyadicQuboRobustRadius(r.radius, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'assignment-QUBO-radius-core-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    compiled = c.actualCompiledProof.certificate,
    requested = exactBinary64Units(r.requiredAbsoluteCoefficientRadius),
    ceiling = replay.certificate.strictRadiusCeilingUnits,
    radiusEstablished =
      ceiling === null || requested * BigInt(ceiling.denominator) < BigInt(ceiling.numerator),
    admitted =
      radiusEstablished && compiled.admission === 'admitted-actual-compiled-host-priorities',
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
        JSON.stringify([
          r.radius.mode,
          String(requested),
          replay.certificate,
          plan,
          compiled.admission,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-assignment-QUBO-radius-admission' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      radiusProof: proof,
      independentRadiusReplay: replay,
      requestedRadiusUnits: String(requested),
      strictRadiusCeilingUnits: ceiling,
      declaredRadiusEstablished: radiusEstablished,
      nominalActualCompiledHostAdmitted:
        compiled.admission === 'admitted-actual-compiled-host-priorities',
      decision: admitted
        ? ('admitted-declared-QUBO-radius-host-plan' as const)
        : ('withhold-declared-radius-host-plan' as const),
      plan,
      hardwareExecuted: false as const,
    },
  };
}
