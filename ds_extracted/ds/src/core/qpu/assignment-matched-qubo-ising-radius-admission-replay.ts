import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import { verifyAssignmentDyadicQuboRobustRadius } from '../../research/assignment-dyadic-qubo-robust-radius-replay.js';
import { verifyAssignmentIsingRobustRadius } from '../../research/assignment-ising-robust-radius-replay.js';
import type {
  AssignmentMatchedQuboIsingRadiusAdmissionRequest,
  compileAssignmentMatchedQuboIsingRadiusAdmission,
} from './assignment-matched-qubo-ising-radius-admission.js';
export type AssignmentMatchedQuboIsingRadiusAdmissionReport = ReturnType<
  typeof compileAssignmentMatchedQuboIsingRadiusAdmission
>;
/** Independently check both actual coefficient representations from the same
 * calibrated assignment and enforce each separately declared strict radius. */
export function verifyAssignmentMatchedQuboIsingRadiusAdmission(
  input: AssignmentMatchedQuboIsingRadiusAdmissionRequest,
  claimed: AssignmentMatchedQuboIsingRadiusAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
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
    throw new RangeError('Matched QUBO/Ising replay criteria and tolerance required');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    qv = verifyAssignmentDyadicQuboRobustRadius(r.qubo, c.quboProof),
    qrProof = c.quboProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !qv.certificate ||
    Object.is(qrProof, null) ||
    JSON.stringify(qv) !== JSON.stringify(c.independentQuboReplay)
  )
    return mismatch('actual QUBO radius replay differs');
  const compiled = qrProof.actualCompiledProof.certificate,
    problem = {
      ...structuredClone(r.qubo.compiled.planning.problem),
      penaltyOneHot: compiled.calibratedPenaltyOneHot,
      penaltyCapacity: compiled.calibratedPenaltyCapacity,
    },
    iv = verifyAssignmentIsingRobustRadius(problem, r.ising, c.isingProof);
  if (!iv.certificate || JSON.stringify(iv) !== JSON.stringify(c.independentIsingReplay))
    return mismatch('same calibrated Ising radius differs');
  const qr = exactBinary64Units(r.requiredQuboAbsoluteRadius),
    ir = exactBinary64Units(r.requiredIsingAbsoluteRadius),
    qc = qv.certificate.strictRadiusCeilingUnits,
    ic = iv.certificate.strictRadiusCeiling,
    qe = qc === null || BigInt(qc.numerator) - qr * BigInt(qc.denominator) > 0n,
    ie = ic === null || BigInt(ic.numerator) - ir * BigInt(ic.denominator) > 0n,
    nominal = compiled.admission === 'admitted-actual-compiled-host-priorities',
    admitted = qe && ie && nominal,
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
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.quboRadiusEstablished,
      c.isingRadiusEstablished,
      c.nominalActualCompiledHostAdmitted,
      c.decision,
      c.plan,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-assignment-matched-QUBO-Ising-radius-admission',
      'matched-actual-assignment-QUBO-and-Ising-declared-radius-admission',
      digest,
      qe,
      ie,
      nominal,
      admitted ? 'admitted-both-declared-coordinate-boxes' : 'withhold-matched-coordinate-boxes',
      plan,
      false,
    ])
  )
    return mismatch('matched strict dual-coordinate admission or plan differs');
  return {
    status: 'verified-assignment-matched-QUBO-Ising-radius-admission' as const,
    certificate: { artifactDigest: digest, plan, hardwareExecuted: false as const },
  };
}
