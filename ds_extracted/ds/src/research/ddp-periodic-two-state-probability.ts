import { createHash } from 'node:crypto';
export interface DdpPeriodicTwoStateRequest {
  readonly model: 'rosen-zener' | 'allen-eberly';
  readonly coupling: number;
  readonly detuning: number;
  readonly timeScale: number;
  readonly repeatedPairs: number;
}
const square = (x: number) => x * x;
const sech = (x: number) => (2 * Math.exp(-x)) / (1 + Math.exp(-2 * x));
/** arXiv:2612.47324v1 Eq. (61),(65),(67),(68).
 * Closed-form infinite-time probabilities in the declared Hamiltonian
 * families; finite repeated-pair series is a geometric approximation,
 * not a generic DDP guarantee or finite device pulse certificate. */
export function evaluateDdpPeriodicTwoStateProbability(input: DdpPeriodicTwoStateRequest) {
  const r = structuredClone(input),
    scope =
      'declared-solvable-Rosen-Zener-Allen-Eberly-infinite-time-DDP-periodic-pair-resummation' as const;
  if (
    !['rosen-zener', 'allen-eberly'].includes(r.model) ||
    ![r.coupling, r.detuning, r.timeScale].every(Number.isFinite) ||
    r.coupling < 0 ||
    r.coupling > 100 ||
    r.detuning < 0 ||
    r.detuning > 100 ||
    r.timeScale <= 0 ||
    r.timeScale > 100 ||
    !Number.isSafeInteger(r.repeatedPairs) ||
    r.repeatedPairs < 1 ||
    r.repeatedPairs > 1000000 ||
    (r.model === 'allen-eberly' && r.detuning === 0)
  )
    throw new RangeError('Invalid two-state DDP model');
  const beta = (Math.PI * r.timeScale * r.detuning) / 2;
  let signedAmplitude: number,
    kind:
      | 'sine-interference'
      | 'cosine-interference'
      | 'hyperbolic-continuation'
      | 'constant-gap-threshold';
  if (r.model === 'rosen-zener') {
    kind = 'sine-interference';
    signedAmplitude = Math.sin((Math.PI * r.timeScale * r.coupling) / 2) * sech(beta);
  } else if (r.coupling >= r.detuning) {
    const q = Math.sqrt((r.coupling - r.detuning) * (r.coupling + r.detuning));
    kind = q === 0 ? 'constant-gap-threshold' : 'cosine-interference';
    signedAmplitude = Math.cos((Math.PI * r.timeScale * q) / 2) * sech(beta);
  } else {
    const q = Math.sqrt((r.detuning - r.coupling) * (r.detuning + r.coupling)),
      alpha = (Math.PI * r.timeScale * q) / 2;
    kind = 'hyperbolic-continuation';
    // beta-alpha evaluated without catastrophic cancellation near coupling 0.
    const gap = (Math.PI * r.timeScale * ((r.coupling * r.coupling) / (r.detuning + q))) / 2;
    signedAmplitude = (Math.exp(-gap) * (1 + Math.exp(-2 * alpha))) / (1 + Math.exp(-2 * beta));
  }
  const probability = square(signedAmplitude);
  if (!Number.isFinite(probability) || probability < 0 || probability > 1 + 8 * Number.EPSILON)
    throw new Error('Numerically invalid probability');
  const ratio = -Math.exp(-2 * beta),
    tailFactor = Math.exp(-2 * beta * r.repeatedPairs);
  // For beta>0, exact amplitude times (1-(-exp(-2beta))^N)
  // is the signed finite ladder sum. At beta=0 it is not convergent.
  const series =
    beta === 0
      ? null
      : {
          signedRatio: ratio,
          finiteSignedAmplitude:
            signedAmplitude *
            (r.repeatedPairs % 2 === 0 ? -Math.expm1(-2 * beta * r.repeatedPairs) : 1 + tailFactor),
          analyticAbsoluteAmplitudeTail:
            square(signedAmplitude) === 0 ? 0 : Math.abs(signedAmplitude) * tailFactor,
          nearestPairProbability: square(signedAmplitude * (1 - ratio)),
        };
  const payload = {
    regime: kind,
    transitionMeaning:
      r.model === 'rosen-zener'
        ? ('opposite-diabatic-state-probability' as const)
        : ('same-diabatic-state-survival-probability' as const),
    infiniteTimeClosedFormProbability: probability,
    signedAmplitude,
    periodicPairSeries: series,
    infiniteTimeOnly: true as const,
    rigorousFloatingPointEnclosureEstablished: false as const,
    measuredHardwarePulseEstablished: false as const,
  };
  return {
    status: 'evaluated-solvable-two-state-DDP-probability' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
