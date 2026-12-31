import { createHash } from 'node:crypto';
import type {
  DdpPeriodicTwoStateRequest,
  evaluateDdpPeriodicTwoStateProbability,
} from './ddp-periodic-two-state-probability.js';
type Result = ReturnType<typeof evaluateDdpPeriodicTwoStateProbability>;
export interface DdpNumericalReplayRequest {
  readonly model: DdpPeriodicTwoStateRequest;
  readonly dimensionlessWindow: number;
  readonly steps: number;
  readonly maximumRefinementDifference: number;
  readonly maximumAsymptoticDifference: number;
}
/** Independent direct dimensionless Schrödinger RK4 integration over
 * [-window,window], with resolution refinement and analytic omitted
 * off-diagonal tail bound. The RK4 refinement is empirical, not a
 * rigorous full numerical error bound. */
export function replayDdpPeriodicTwoStateNumerically(input: DdpNumericalReplayRequest, p: Result) {
  const r = structuredClone(input),
    s = r.model,
    c = p.certificate,
    fail = (reason: string) => ({
      status: 'numerical-replay-withheld' as const,
      reason,
      certificate: null,
    });
  if (
    !Object.is(p.status, 'evaluated-solvable-two-state-DDP-probability') ||
    !['rosen-zener', 'allen-eberly'].includes(s.model) ||
    !Number.isFinite(r.dimensionlessWindow) ||
    r.dimensionlessWindow < 1 ||
    r.dimensionlessWindow > 40 ||
    !Number.isSafeInteger(r.steps) ||
    r.steps < 32 ||
    r.steps > 200000 ||
    !Number.isFinite(r.maximumRefinementDifference) ||
    r.maximumRefinementDifference <= 0 ||
    !Number.isFinite(r.maximumAsymptoticDifference) ||
    r.maximumAsymptoticDifference <= 0
  )
    return fail('invalid replay bounds');
  if (
    ![s.coupling, s.detuning, s.timeScale].every(Number.isFinite) ||
    s.coupling < 0 ||
    s.coupling > 100 ||
    s.detuning < 0 ||
    s.detuning > 100 ||
    s.timeScale <= 0 ||
    s.timeScale > 100 ||
    (s.model === 'allen-eberly' && s.detuning === 0)
  )
    return fail('invalid channel model');
  const { artifactDigest, ...payload } = c;
  if (
    createHash('sha256')
      .update(JSON.stringify([s, payload]))
      .digest('hex') !== artifactDigest ||
    !Object.is(c.infiniteTimeOnly, true) ||
    !Object.is(c.rigorousFloatingPointEnclosureEstablished, false) ||
    !Object.is(c.measuredHardwarePulseEstablished, false)
  )
    return fail('input or scope binding differs');
  const w = r.dimensionlessWindow;
  const derivative = (t: number, y: number[]) => {
    const d =
        (s.timeScale / 2) * (s.model === 'rosen-zener' ? s.detuning : s.detuning * Math.tanh(t)),
      o = ((s.timeScale / 2) * s.coupling) / Math.cosh(t);
    // d/dt psi = -i [(d,o),(o,-d)] psi; real/im parts.
    return [
      d * y[1]! + o * y[3]!,
      -d * y[0]! - o * y[2]!,
      o * y[1]! - d * y[3]!,
      -o * y[0]! + d * y[2]!,
    ];
  };
  const simulate = (steps: number) => {
    const h = (2 * w) / steps;
    let y = [1, 0, 0, 0];
    const combine = (a: number[], b: number[], z: number) => a.map((x, i) => x + z * b[i]!);
    for (let j = 0; j < steps; j++) {
      const t = -w + j * h,
        k1 = derivative(t, y),
        k2 = derivative(t + h / 2, combine(y, k1, h / 2)),
        k3 = derivative(t + h / 2, combine(y, k2, h / 2)),
        k4 = derivative(t + h, combine(y, k3, h));
      y = y.map((v, i) => v + (h * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!)) / 6);
    }
    const norm = y.reduce((z, v) => z + v * v, 0),
      prob =
        s.model === 'rosen-zener' ? y[2]! * y[2]! + y[3]! * y[3]! : y[0]! * y[0]! + y[1]! * y[1]!;
    return { prob, norm };
  };
  const coarse = simulate(r.steps),
    fine = simulate(r.steps * 2),
    delta = Math.abs(coarse.prob - fine.prob),
    difference = Math.abs(fine.prob - c.infiniteTimeClosedFormProbability),
    tail = Math.min(1, 4 * s.coupling * s.timeScale * Math.exp(-w));
  if (
    ![coarse.prob, coarse.norm, fine.prob, fine.norm, delta, difference].every(Number.isFinite) ||
    Math.abs(fine.norm - 1) > r.maximumRefinementDifference ||
    delta > r.maximumRefinementDifference ||
    difference > tail + r.maximumAsymptoticDifference
  )
    return fail('numerical refinement or infinite-time comparison not established');
  return {
    status: 'independent-solvable-two-state-numerical-crosscheck' as const,
    certificate: {
      coarse,
      fine,
      refinementDifference: delta,
      closedFormDifference: difference,
      omittedCouplingProbabilityTailUpper: tail,
      rigorousDiscretizationErrorBoundEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
