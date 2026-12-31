import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evolveBregmanDiracSchedule,
  type BregmanDiracSchedule,
} from '../src/research/bregman-dirac-schedule.js';
const base: BregmanDiracSchedule = {
  startTime: 0.5,
  endTime: 1.25,
  length: 2 * Math.PI,
  speedOfLight: 1,
  mass: 1,
  objective: [0, 0, 0, 0],
  objectiveTolerance: 0,
  initialReal: [0.5, 0, 0.5, 0, 0.5, 0, 0.5, 0],
  initialImag: Array<number>(8).fill(0),
  scheme: 'strang',
  scalings: [{ gamma1: 0, gamma2: 0, gamma3: 0 }],
};
test('time-dependent mass phase has second order midpoint convergence for a zero momentum spinor', () => {
  const exact = Math.exp(base.endTime) - Math.exp(base.startTime);
  const config = (n: number) => ({
    ...base,
    scalings: Array.from({ length: n }, (_, i) => ({
      gamma1: 0,
      gamma2: 0,
      gamma3: base.startTime + ((i + 0.5) * (base.endTime - base.startTime)) / n,
    })),
  });
  const error = (n: number) => {
    const r = evolveBregmanDiracSchedule(config(n));
    return Math.hypot(r.real[0]! - Math.cos(exact) / 2, r.imag[0]! + Math.sin(exact) / 2);
  };
  assert.ok(error(4) / error(8) > 3.8 && error(4) / error(8) < 4.2);
  const out = evolveBregmanDiracSchedule(config(8));
  assert.ok(Math.abs(out.idealTargetMass - 1) < 1e-12);
  assert.equal(out.uniformTargetMass, 1);
  assert.equal(out.sampleAudit[0]!.sampleTime, 0.546875);
});
test('objective statistics retain original units and match independent final distribution', () => {
  const objective = [-1, 0, 1, 2];
  const r = evolveBregmanDiracSchedule({
    ...base,
    objective,
    objectiveTolerance: 1,
    scalings: [
      { gamma1: 0.1, gamma2: 0.3, gamma3: -0.2 },
      { gamma1: 0.2, gamma2: 0.4, gamma3: -0.3 },
    ],
  });
  assert.equal(r.gridMinimum, -1);
  assert.equal(r.uniformTargetMass, 0.5);
  assert.equal(r.idealTargetMass, r.probabilities[0]! + r.probabilities[1]!);
  assert.ok(
    Math.abs(r.expectedObjective - r.probabilities.reduce((s, v, i) => s + objective[i]! * v, 0)) <
      1e-12,
  );
  assert.ok(r.maxNormDrift < 1e-12);
});
test('invalid domain, time, scaling or effective coefficient underflow fails closed', () => {
  assert.throws(() => evolveBregmanDiracSchedule({ ...base, startTime: 0 }), /schedule/);
  assert.throws(
    () =>
      evolveBregmanDiracSchedule({ ...base, scalings: [{ gamma1: 1000, gamma2: 0, gamma3: 0 }] }),
    /scaling/,
  );
  assert.throws(
    () => evolveBregmanDiracSchedule({ ...base, speedOfLight: Number.MIN_VALUE }),
    /underflow/,
  );
  assert.throws(() => evolveBregmanDiracSchedule({ ...base, objectiveTolerance: -1 }), /schedule/);
});
