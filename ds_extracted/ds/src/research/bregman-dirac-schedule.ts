import { evolveDiracGrid, type DiracGridRequest } from './dirac-grid.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';

/** A finite time-dependent specialization of arXiv:2612.40265v1 Eq. 26.
 * Units use hbar=1. Caller supplies gamma samples at left endpoints (Lie)
 * or midpoints (Strang), not a claimed analytic continuous solution.
 */
export interface BregmanScalingSample {
  readonly gamma1: number;
  readonly gamma2: number;
  readonly gamma3: number;
}
export interface BregmanDiracSchedule {
  readonly startTime: number;
  readonly endTime: number;
  readonly length: number;
  readonly speedOfLight: number;
  readonly mass: number;
  readonly objective: readonly number[];
  readonly objectiveTolerance: number;
  readonly initialReal: readonly number[];
  readonly initialImag: readonly number[];
  readonly scheme: DiracGridRequest['scheme'];
  readonly scalings: readonly BregmanScalingSample[];
}
const isArray = (x: unknown): boolean => Array.isArray(x);
export function evolveBregmanDiracSchedule(r: BregmanDiracSchedule) {
  const {
    startTime,
    endTime,
    length,
    speedOfLight: c,
    mass,
    objective,
    objectiveTolerance,
    scheme,
    scalings,
  } = r;
  if (
    !Number.isFinite(startTime) ||
    startTime <= 0 ||
    !Number.isFinite(endTime) ||
    endTime <= startTime ||
    !Number.isFinite(c) ||
    c <= 0 ||
    !Number.isFinite(mass) ||
    mass <= 0 ||
    !Number.isFinite(objectiveTolerance) ||
    objectiveTolerance < 0 ||
    !['lie', 'strang'].includes(scheme) ||
    !isArray(objective) ||
    objective.length < 2 ||
    objective.length > 64 ||
    !Array.from(objective).every(Number.isFinite) ||
    !isArray(scalings) ||
    scalings.length < 1 ||
    scalings.length > 8192 ||
    (scalings.length + 1) * objective.length ** 2 > 2_000_000
  )
    throw new RangeError('Invalid bounded Bregman Dirac schedule');
  const dt = (endTime - startTime) / scalings.length;
  if (!Number.isFinite(dt) || dt <= 0) throw new RangeError('Invalid Dirac time step');
  const min = Math.min(...objective),
    threshold = exactBinary64Units(objectiveTolerance);
  const targets = objective.map(
    (v) => exactBinary64Units(v) - exactBinary64Units(min) <= threshold,
  );
  const initialNorm = r.initialReal.reduce((s, a, i) => s + a * a + r.initialImag[i]! ** 2, 0);
  let real = Array.from(r.initialReal),
    imag = Array.from(r.initialImag),
    maxNormDrift = 0;
  let last: ReturnType<typeof evolveDiracGrid> | undefined;
  const sampleAudit = [];
  for (let i = 0; i < scalings.length; i++) {
    const { gamma1, gamma2, gamma3 } = scalings[i]!;
    if (![gamma1, gamma2, gamma3].every((v) => Number.isFinite(v) && Math.abs(v) <= 100))
      throw new RangeError('Bregman scaling outside finite reference domain');
    const kineticSpeed = c * Math.exp(gamma1),
      massEnergy = mass * c * c * Math.exp(gamma1 + gamma3),
      potentialScale = Math.exp(gamma1 + gamma2 + gamma3);
    if (
      !Number.isFinite(kineticSpeed) ||
      kineticSpeed <= 0 ||
      !Number.isFinite(massEnergy) ||
      massEnergy <= 0 ||
      !Number.isFinite(potentialScale) ||
      potentialScale <= 0
    )
      throw new RangeError('Bregman effective coefficients overflow or underflow');
    const potential = objective.map((v) => v * potentialScale);
    if (potential.some((v, j) => !Number.isFinite(v) || (objective[j] !== 0 && v === 0)))
      throw new RangeError('Bregman objective coefficient overflow or underflow');
    last = evolveDiracGrid({
      length,
      kineticSpeed,
      massEnergy,
      potential,
      scheme,
      steps: 1,
      time: dt,
      initialReal: real,
      initialImag: imag,
    });
    real = last.real;
    imag = last.imag;
    const norm = last.probabilities.reduce((sum, p) => sum + p, 0);
    maxNormDrift = Math.max(maxNormDrift, Math.abs(norm - initialNorm));
    sampleAudit.push({
      sampleTime: startTime + (i + (scheme === 'strang' ? 0.5 : 0)) * dt,
      kineticSpeed,
      massEnergy,
      potentialScale,
      initialBranches: last.initialBranches,
      finalBranches: last.finalBranches,
    });
  }
  if (last === undefined || !Number.isFinite(maxNormDrift) || maxNormDrift > 1e-8)
    throw new RangeError('Bregman schedule lost numerical normalization');
  const expectedObjective = last.probabilities.reduce((sum, p, i) => sum + p * objective[i]!, 0);
  if (!Number.isFinite(expectedObjective))
    throw new RangeError('Bregman objective expectation overflow');
  return {
    real,
    imag,
    probabilities: last.probabilities,
    expectedObjective,
    gridMinimum: min,
    idealTargetMass: last.probabilities.reduce((s, p, i) => s + (targets[i] ? p : 0), 0),
    uniformTargetMass: targets.filter(Boolean).length / objective.length,
    targetGridPoints: targets.filter(Boolean).length,
    sampleAudit,
    maxNormDrift,
    evidenceScope: 'finite-classical-time-sampled-dirac-reference' as const,
  };
}
