import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyFinitePassiveNumberCumulantObstruction } from '../../research/finite-passive-number-cumulant-obstruction-replay.js';
import type {
  PassiveLinearRecoveryObstructionGateRequest,
  certifyPassiveLinearRecoveryObstructionGate,
} from './passive-linear-recovery-obstruction-gate.js';
export type PassiveLinearRecoveryObstructionGateReport = ReturnType<
  typeof certifyPassiveLinearRecoveryObstructionGate
>;
/** Replay moment and face evidence before reclassifying the tolerance.
 * No lack-of-obstruction result may be promoted to physical admission. */
export function verifyPassiveLinearRecoveryObstructionGate(
  input: PassiveLinearRecoveryObstructionGateRequest,
  claimed: PassiveLinearRecoveryObstructionGateReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.model.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyFinitePassiveNumberCumulantObstruction(r.model, c.obstructionProof);
  if (!v.certificate || Object.is(c.obstructionProof.certificate, null))
    return mismatch('passive cumulant proof replay withheld');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const cap = f(r.maxTraceDistancePerWord);
    if (cap.n < 0n || cap.n > cap.d)
      throw new RangeError('Invalid passive trace-distance tolerance');
    const bound = f(v.certificate.networkIndependentWorstFaceMeanTraceDistanceLowerBound),
      fixed = f(c.obstructionProof.certificate.worstInputTraceDistanceLowerBound),
      all = bound.n * cap.d > cap.n * bound.d,
      one = all || fixed.n * cap.d > cap.n * fixed.d,
      status = all
        ? 'certified-passive-linear-independent-preparation-target-excluded'
        : one
          ? 'certified-supplied-passive-network-target-excluded'
          : 'passive-linear-obstruction-inconclusive';
    if (
      p.status !== status ||
      JSON.stringify([
        c.independentObstructionReplay,
        c.allPassiveNetworksWithDeclaredPreparationExcluded,
        c.suppliedNetworkExcluded,
        c.networkIndependentLowerBound,
        c.suppliedNetworkWorstInputLowerBound,
        c.successfulPhysicalRealizationEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          v,
          all,
          one,
          v.certificate.networkIndependentWorstFaceMeanTraceDistanceLowerBound,
          c.obstructionProof.certificate.worstInputTraceDistanceLowerBound,
          false,
          false,
        ])
    )
      return mismatch('passive tolerance exclusion or realization scope differs');
    return {
      status: 'verified-passive-linear-obstruction-gate-decision' as const,
      certificate: {
        allPassiveNetworksWithDeclaredPreparationExcluded: all,
        suppliedNetworkExcluded: one,
        successfulPhysicalRealizationEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'passive-linear-obstruction-gate-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
