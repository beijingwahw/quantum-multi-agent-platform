import {
  certifyAuxiliaryStarGate,
  type AuxiliaryStarGateRequest,
} from './auxiliary-star-gate-certificate.js';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational,
} from './bounded-complex-rational.js';
import { roundExactBinary64Units } from '../utils/exact-binary64.js';
export interface AuxiliaryStarPerturbationRequest {
  readonly gate: AuxiliaryStarGateRequest;
  /** Dimensionless G*t / π; G is the actual bright coupling magnitude. */
  readonly pulseAreaInPi: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  /** Dimensionless residual auxiliary detuning δ/G, interpreted in the effective 2-level bright/auxiliary sector. */
  readonly residualDetuningOverCoupling: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Effective-model perturbation ledger. Bright/auxiliary analytic dynamics
 * distinguish state-dependent leakage from accepted Choi fidelity. The exact
 * Duhamel upper bound on operator error uses π<355/113 and applies to the
 * declared ideal resonant reflection, not automatically to the requested gate. */
export function evaluateAuxiliaryStarPerturbation(r: AuxiliaryStarPerturbationRequest) {
  const gate = certifyAuxiliaryStarGate(r.gate),
    A = boundedComplexRational(r.gate.maxIntegerBits),
    { f, pc, add, sub, mul, scale } = A;
  const parse = (x: AuxiliaryStarPerturbationRequest['pulseAreaInPi']) =>
    pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const area = parse(r.pulseAreaInPi),
    detuning = parse(r.residualDetuningOverCoupling),
    abs = (x: SignedRational) => f(x.n < 0n ? -x.n : x.n, x.d),
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  if (area.n < 0n || cmp(area, f(16n)) > 0n || cmp(abs(detuning), f(16n)) > 0n)
    throw new RangeError('Auxiliary perturbation dimensionless domain exceeded');
  const display = (v: SignedRational) => {
    const x = roundExactBinary64Units(v.n * (1n << 1074n), v.d);
    if (x === null) throw new RangeError('Auxiliary perturbation display overflow');
    return x;
  };
  const areaError = abs(sub(area, f(1n))),
    perturbation = add(areaError, mul(area, abs(detuning))),
    uncapped = scale(perturbation, 355n, 113n),
    error = cmp(uncapped, f(2n)) > 0n ? f(2n) : uncapped,
    squared = mul(error, error),
    maxLeakage = cmp(squared, f(1n)) > 0n ? f(1n) : squared;
  const realOverlapLower = sub(f(1n), scale(squared, 1n, 2n)),
    fidelityLower = realOverlapLower.n <= 0n ? f(0n) : mul(realOverlapLower, realOverlapLower);
  const t = display(area) * Math.PI,
    d = display(detuning) / 2,
    omega = Math.hypot(1, d),
    theta = omega * t,
    phase = d * t,
    c = Math.cos(theta),
    s = Math.sin(theta),
    phaseCos = Math.cos(phase),
    phaseSin = Math.sin(phase),
    imag = (d / omega) * s;
  const brightRe = phaseCos * c + phaseSin * imag,
    brightIm = phaseCos * imag - phaseSin * c;
  const leakage = (s / omega) ** 2,
    survival = 1 - leakage / 8,
    unconditionalChoi = ((7 - brightRe) ** 2 + brightIm ** 2) / 64;
  return {
    gate,
    dimensionlessPulseAreaInPi: ser(area),
    residualDetuningOverCoupling: ser(detuning),
    brightReturnAmplitude: { real: brightRe, imaginary: brightIm },
    maximumInputLeakage: leakage,
    meanComputationalAcceptance: survival,
    unconditionalChoiFidelityAgainstIdealReflection: unconditionalChoi,
    conditionalChoiFidelityAgainstIdealReflection: unconditionalChoi / survival,
    operatorErrorUpperBound: ser(error),
    maximumInputLeakageUpperBound: ser(maxLeakage),
    worstPureInputFidelityLowerBoundAgainstIdealReflection: ser(fidelityLower),
    requestedTargetMatchesIdealReflection: gate.computationalEquivalentUpToGlobalPhase,
    model: 'three-level-effective-bright-auxiliary' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
