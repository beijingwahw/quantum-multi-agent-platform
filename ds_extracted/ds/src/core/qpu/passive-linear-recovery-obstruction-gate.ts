import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  certifyFinitePassiveNumberCumulantObstruction,
  type FinitePassiveNumberCumulantObstructionRequest,
} from '../../research/finite-passive-number-cumulant-obstruction.js';
import { verifyFinitePassiveNumberCumulantObstruction } from '../../research/finite-passive-number-cumulant-obstruction-replay.js';
export interface PassiveLinearRecoveryObstructionGateRequest {
  readonly model: FinitePassiveNumberCumulantObstructionRequest;
  /** Required trace distance upper tolerance on every input word. */
  readonly maxTraceDistancePerWord: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** A lower-bound-only admission guard: reject a passive linear independent
 * preparation target if its certified network-independent face bound
 * exceeds the tolerance, or reject the specific supplied unitary if a
 * word bound does. Otherwise report inconclusive, not successful synthesis. */
export function certifyPassiveLinearRecoveryObstructionGate(
  input: PassiveLinearRecoveryObstructionGateRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.model.maxIntegerBits),
    scope = 'passive-linear-independent-preparation-trace-distance-obstruction-gate' as const,
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const cap = f(r.maxTraceDistancePerWord);
    if (cap.n < 0n || cap.n > cap.d)
      throw new RangeError('Invalid passive trace-distance tolerance');
    const proof = certifyFinitePassiveNumberCumulantObstruction(r.model),
      v = verifyFinitePassiveNumberCumulantObstruction(r.model, proof);
    if (!proof.certificate || !v.certificate)
      return {
        status: 'passive-linear-obstruction-evidence-withheld' as const,
        scope,
        certificate: null,
      };
    const any = f(v.certificate.networkIndependentWorstFaceMeanTraceDistanceLowerBound),
      fixed = f(proof.certificate.worstInputTraceDistanceLowerBound),
      gt = (x: typeof cap, y: typeof cap) => x.n * y.d > y.n * x.d,
      allNetworksExcluded = gt(any, cap),
      suppliedNetworkExcluded = allNetworksExcluded || gt(fixed, cap);
    return {
      status: allNetworksExcluded
        ? ('certified-passive-linear-independent-preparation-target-excluded' as const)
        : suppliedNetworkExcluded
          ? ('certified-supplied-passive-network-target-excluded' as const)
          : ('passive-linear-obstruction-inconclusive' as const),
      scope,
      certificate: {
        obstructionProof: proof,
        independentObstructionReplay: v,
        allPassiveNetworksWithDeclaredPreparationExcluded: allNetworksExcluded,
        suppliedNetworkExcluded,
        networkIndependentLowerBound:
          v.certificate.networkIndependentWorstFaceMeanTraceDistanceLowerBound,
        suppliedNetworkWorstInputLowerBound: proof.certificate.worstInputTraceDistanceLowerBound,
        successfulPhysicalRealizationEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'passive-linear-obstruction-gate-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
