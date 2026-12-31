import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import {
  certifyAssignmentDyadicQuboRobustRadius,
  type AssignmentDyadicQuboRobustRadiusRequest,
} from '../../research/assignment-dyadic-qubo-robust-radius.js';
import { verifyAssignmentDyadicQuboRobustRadius } from '../../research/assignment-dyadic-qubo-robust-radius-replay.js';
import {
  certifyAssignmentIsingRobustRadius,
  type AssignmentIsingRobustRadiusRequest,
} from '../../research/assignment-ising-robust-radius.js';
import { verifyAssignmentIsingRobustRadius } from '../../research/assignment-ising-robust-radius-replay.js';
export interface AssignmentMatchedQuboIsingRadiusAdmissionRequest {
  readonly qubo: AssignmentDyadicQuboRobustRadiusRequest;
  readonly ising: AssignmentIsingRobustRadiusRequest;
  readonly requiredQuboAbsoluteRadius: number;
  readonly requiredIsingAbsoluteRadius: number;
}
/** Require separate exact coefficient-box margins in the actual rounded QUBO
 * and Ising representations of the same calibrated assignment. The absolute
 * radii have different monomial coordinates and are never treated as equal. */
export function compileAssignmentMatchedQuboIsingRadiusAdmission(
  input: AssignmentMatchedQuboIsingRadiusAdmissionRequest,
) {
  const r = structuredClone(input),
    scope = 'matched-actual-assignment-QUBO-and-Ising-declared-radius-admission' as const;
  if (
    !Number.isFinite(r.requiredQuboAbsoluteRadius) ||
    r.requiredQuboAbsoluteRadius < 0 ||
    r.requiredQuboAbsoluteRadius > 1e12 ||
    !Number.isFinite(r.requiredIsingAbsoluteRadius) ||
    r.requiredIsingAbsoluteRadius < 0 ||
    r.requiredIsingAbsoluteRadius > 1e12 ||
    r.qubo.mode !== r.ising.mode ||
    exactBinary64Units(r.qubo.compiled.planning.calibration.additiveTolerance) !==
      exactBinary64Units(r.ising.additiveTolerance)
  )
    throw new RangeError('Matched QUBO/Ising radius criteria and tolerance required');
  const qp = certifyAssignmentDyadicQuboRobustRadius(r.qubo),
    qv = verifyAssignmentDyadicQuboRobustRadius(r.qubo, qp);
  if (!qp.certificate || !qv.certificate)
    return {
      status: 'assignment-matched-radius-QUBO-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const compiled = qp.certificate.actualCompiledProof.certificate,
    problem = {
      ...structuredClone(r.qubo.compiled.planning.problem),
      penaltyOneHot: compiled.calibratedPenaltyOneHot,
      penaltyCapacity: compiled.calibratedPenaltyCapacity,
    },
    ip = certifyAssignmentIsingRobustRadius(problem, r.ising),
    iv = verifyAssignmentIsingRobustRadius(problem, r.ising, ip);
  if (!iv.certificate)
    return {
      status: 'assignment-matched-radius-Ising-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const qr = exactBinary64Units(r.requiredQuboAbsoluteRadius),
    ir = exactBinary64Units(r.requiredIsingAbsoluteRadius),
    qc = qv.certificate.strictRadiusCeilingUnits,
    ic = iv.certificate.strictRadiusCeiling,
    qEstablished = qc === null || qr * BigInt(qc.denominator) < BigInt(qc.numerator),
    iEstablished = ic === null || ir * BigInt(ic.denominator) < BigInt(ic.numerator),
    admitted =
      qEstablished &&
      iEstablished &&
      compiled.admission === 'admitted-actual-compiled-host-priorities',
    plan = admitted
      ? {
          penaltyOneHot: problem.penaltyOneHot,
          penaltyCapacity: problem.penaltyCapacity,
          roundedQubo: compiled.actualRoundedQubo,
          method: compiled.evaluationMethod,
        }
      : null,
    digest = createHash('sha256')
      .update(JSON.stringify([qv.certificate, iv.certificate, String(qr), String(ir), plan]))
      .digest('hex');
  return {
    status: 'compiled-verified-assignment-matched-QUBO-Ising-radius-admission' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      quboProof: qp,
      independentQuboReplay: qv,
      isingProof: ip,
      independentIsingReplay: iv,
      quboRadiusEstablished: qEstablished,
      isingRadiusEstablished: iEstablished,
      nominalActualCompiledHostAdmitted:
        compiled.admission === 'admitted-actual-compiled-host-priorities',
      decision: admitted
        ? ('admitted-both-declared-coordinate-boxes' as const)
        : ('withhold-matched-coordinate-boxes' as const),
      plan,
      hardwareExecuted: false as const,
    },
  };
}
