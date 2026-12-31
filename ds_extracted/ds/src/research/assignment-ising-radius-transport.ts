import { toIsing, type AssignmentProblem, type IsingModel } from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { digestRoundedHostIsing } from '../core/qpu/rounded-ising-model-digest.js';
import {
  certifyAssignmentIsingRobustRadius,
  type AssignmentIsingRobustRadiusRequest,
} from './assignment-ising-robust-radius.js';

export interface AssignmentIsingRadiusTransportRequest extends AssignmentIsingRobustRadiusRequest {
  readonly target: IsingModel;
  readonly downscaleExponent: number;
  readonly requestedTargetRadius: number;
}
/** Transport a strict host fixed-reference cover radius only when every
 * present coefficient of the declared target is an exact common power-of-two
 * rescaling. The additive offset may change; no provider claim is trusted. */
export function certifyAssignmentIsingRadiusTransport(
  problem: AssignmentProblem,
  r: AssignmentIsingRadiusTransportRequest,
) {
  if (
    !Number.isSafeInteger(r.downscaleExponent) ||
    r.downscaleExponent < 0 ||
    r.downscaleExponent > 1074 ||
    !Number.isFinite(r.requestedTargetRadius) ||
    r.requestedTargetRadius < 0
  )
    throw new RangeError('Invalid declared Ising radius transport request');
  const source = toIsing(problem),
    target = r.target,
    scale = 1n << BigInt(r.downscaleExponent);
  const proof = certifyAssignmentIsingRobustRadius(problem, r);
  const common = {
    sourceProof: proof,
    downscaleExponent: r.downscaleExponent,
    transportedAdditiveTolerance: {
      numerator: exactBinary64Units(r.additiveTolerance).toString(),
      denominator: scale.toString(),
      exponent2: -1074 as const,
    },
    scope: 'exact-declared-host-ising-power-of-two-radius-transport-not-device' as const,
  };
  if (
    proof.status !== 'positive-strict-cover-radius' &&
    proof.status !== 'vacuous-unbounded-cover-radius'
  )
    return {
      ...common,
      status: 'source-radius-not-certified' as const,
      targetDigest: null,
      targetCeiling: null,
    };
  if (
    target.nqubits !== source.nqubits ||
    !Array.isArray(target.h) ||
    target.h.length !== source.h.length ||
    !(target.J instanceof Map) ||
    target.J.size !== source.J.size ||
    !Number.isFinite(target.offset)
  )
    return {
      ...common,
      status: 'target-coefficients-not-exactly-scaled' as const,
      targetDigest: null,
      targetCeiling: null,
    };
  const exact = (x: number, y: unknown) =>
    typeof y === 'number' &&
    Number.isFinite(y) &&
    exactBinary64Units(y) * scale === exactBinary64Units(x);
  for (const [i, v] of source.h.entries())
    if (!exact(v, target.h[i]))
      return {
        ...common,
        status: 'target-coefficients-not-exactly-scaled' as const,
        targetDigest: null,
        targetCeiling: null,
      };
  for (const [key, v] of source.J)
    if (!exact(v, target.J.get(key)))
      return {
        ...common,
        status: 'target-coefficients-not-exactly-scaled' as const,
        targetDigest: null,
        targetCeiling: null,
      };
  const targetDigest = digestRoundedHostIsing(target);
  const offsetShift = exactBinary64Units(target.offset) * scale - exactBinary64Units(source.offset);
  if (proof.status === 'vacuous-unbounded-cover-radius')
    return {
      ...common,
      status: 'target-radius-certified' as const,
      targetDigest,
      targetCeiling: null,
      offsetShiftNumerator: offsetShift.toString(),
      offsetShiftDenominator: scale.toString(),
    };
  const ceiling = proof.strictRadiusCeiling,
    denominator = BigInt(ceiling.denominator) * scale;
  const certified =
    exactBinary64Units(r.requestedTargetRadius) * denominator < BigInt(ceiling.numerator);
  return {
    ...common,
    status: certified
      ? ('target-radius-certified' as const)
      : ('target-radius-not-certified' as const),
    targetDigest,
    targetCeiling: {
      numerator: ceiling.numerator,
      denominator: denominator.toString(),
      exponent2: -1074 as const,
      strict: true as const,
    },
    offsetShiftNumerator: offsetShift.toString(),
    offsetShiftDenominator: scale.toString(),
  };
}
