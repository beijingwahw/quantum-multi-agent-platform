import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface TraceSpeedRational {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface ExactHybridTraceSpeedMetrologyRequest {
  readonly bellWeight: TraceSpeedRational;
  readonly amplitudeSurvival: TraceSpeedRational;
  readonly dephasingFactor: TraceSpeedRational;
  readonly maximumRationalBits: number;
}
const cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
/** arXiv:2612.47319v1 Eqs. (25),(30),(41). Specific white-noise
 * Bell mixture, independent zero-temperature amplitude damping and
 * real dephasing, phase encoded with symmetric local generator.
 * No finite-sample or hardware certification follows from this model. */
export function evaluateExactHybridTraceSpeedMetrology(
  input: ExactHybridTraceSpeedMetrologyRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-hybrid-two-qubit-phase-probe-exact-trace-speed-joint-and-separable-readout' as const;
  const a = boundedComplexRational(r.maximumRationalBits),
    parse = (x: TraceSpeedRational) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const mu = parse(r.bellWeight),
    g = parse(r.amplitudeSurvival),
    D = parse(r.dephasingFactor);
  const one = a.f(1n),
    zero = a.f(0n),
    negOne = a.f(-1n);
  if (
    cmp(mu, zero) < 0n ||
    cmp(mu, one) > 0n ||
    cmp(g, negOne) < 0n ||
    cmp(g, one) > 0n ||
    cmp(D, negOne) < 0n ||
    cmp(D, one) > 0n
  )
    throw new RangeError('Invalid hybrid metrology channel parameters');
  const eta = a.mul(g, g),
    c0 = a.mul(a.mul(mu, g), D),
    w = a.scale(c0, 1n, 2n),
    w2 = a.mul(w, w),
    p00 = a.scale(a.sub(a.f(2n), a.mul(a.sub(one, mu), eta)), 1n, 4n),
    p01 = a.scale(a.sub(a.f(2n), a.mul(a.add(one, mu), eta)), 1n, 4n),
    p10 = a.scale(a.mul(a.sub(one, mu), eta), 1n, 4n),
    p11 = a.scale(a.mul(a.add(one, mu), eta), 1n, 4n),
    s = a.add(p00, p11),
    local = a.mul(c0, c0),
    joint = a.mul(local, a.f(s.d, s.n)),
    half = a.f(1n, 2n);
  if (
    cmp(a.add(a.add(p00, p01), a.add(p10, p11)), one) !== 0n ||
    [p00, p01, p10, p11].some((x) => x.n < 0n) ||
    cmp(w2, a.mul(p00, p11)) > 0n
  )
    throw new Error('Invalid hybrid density');
  const emit = serializeSignedRational;
  const payload = {
    populations: [p00, p01, p10, p11].map(emit),
    signedEvenCoherence: emit(w),
    evenBlockPopulation: emit(s),
    traceSpeedSquared: emit(w2),
    qfi: emit(joint),
    attainableJointBellCfi: emit(joint),
    singleCopySeparableAndUnassistedLoccCfiCeiling: emit(local),
    strictJointReadoutGain: cmp(joint, local) > 0n,
    probePptEntangled: cmp(w2, a.mul(p01, p10)) > 0n,
    symmetricEncodingMetrologicalEntanglement: cmp(joint, half) > 0n,
    strictMetrologicalJointOnlyWindow: cmp(joint, half) > 0n && cmp(local, half) <= 0n,
    phaseCorrectionRequired: w.n < 0n,
    requiresLocallyAlignedOperatingPhase: true as const,
    finiteStatisticalWitnessEstablished: false as const,
    hardwareMeasurementExecuted: false as const,
  };
  return {
    status: 'certified-exact-hybrid-trace-speed-metrology' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
