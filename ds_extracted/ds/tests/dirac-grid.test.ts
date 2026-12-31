import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evolveDiracGrid, type DiracGridRequest } from '../src/research/dirac-grid.js';
const sample: DiracGridRequest = {
  length: 2 * Math.PI,
  kineticSpeed: 0.75,
  massEnergy: 1.2,
  potential: [0, 0, 0, 0],
  initialReal: [0.5, 0, 0, 0, -0.5, 0, 0, 0],
  initialImag: [0, 0, 0.5, 0, 0, 0, -0.5, 0],
  time: 0.7,
  steps: 1,
  scheme: 'strang',
};
const close = (a: number, b: number, tol = 1e-12) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
test('a plane wave has the exact two-component Dirac dispersion and negative Nyquist convention', () => {
  const r = evolveDiracGrid(sample);
  const omega = Math.hypot(0.75, 1.2),
    cos = Math.cos(0.7 * omega),
    sin = Math.sin(0.7 * omega);
  for (let i = 0; i < 4; i++) {
    const a = sample.initialReal[2 * i]!,
      b = sample.initialImag[2 * i]!;
    close(r.real[2 * i]!, cos * a + ((sin * 1.2) / omega) * b);
    close(r.imag[2 * i]!, cos * b - ((sin * 1.2) / omega) * a);
    close(r.real[2 * i + 1]!, ((sin * 0.75) / omega) * b);
    close(r.imag[2 * i + 1]!, ((-sin * 0.75) / omega) * a);
    close(r.probabilities[i]!, 0.25);
  }
  close(r.initialBranches.positive, r.finalBranches.positive);
  close(r.initialBranches.negative, r.finalBranches.negative);
  const nyquist = evolveDiracGrid({
    ...sample,
    initialReal: [0.5, 0, -0.5, 0, 0.5, 0, -0.5, 0],
    initialImag: Array<number>(8).fill(0),
  });
  assert.ok(nyquist.imag[1]! > 0);
});
test('constant potential contributes a global phase only; zero kinetic case is exact', () => {
  const free = evolveDiracGrid(sample),
    shifted = evolveDiracGrid({ ...sample, potential: [1, 1, 1, 1], steps: 5 });
  const a = Math.cos(sample.time),
    b = Math.sin(sample.time);
  free.real.forEach((v, i) => {
    close(shifted.real[i]!, a * v + b * free.imag[i]!);
    close(shifted.imag[i]!, a * free.imag[i]! - b * v);
  });
  const noKinetic = evolveDiracGrid({
    ...sample,
    kineticSpeed: 0,
    massEnergy: 0,
    potential: [1, 2, 3, 4],
    steps: 3,
  });
  noKinetic.probabilities.forEach((p) => close(p, 0.25));
  close(noKinetic.expectedPotential, 2.5);
  close(noKinetic.finalBranches.zero, 1);
});
test('symmetric splitting reduces temporal discretization error on a matched inhomogeneous grid', () => {
  const config = { ...sample, potential: [0, -1.2, 0.4, 1.4], time: 0.9 };
  const ref = evolveDiracGrid({ ...config, steps: 1024 });
  const error = (r: ReturnType<typeof evolveDiracGrid>) =>
    Math.hypot(
      ...r.real.map((x, i) => x - ref.real[i]!),
      ...r.imag.map((x, i) => x - ref.imag[i]!),
    );
  const s4 = error(evolveDiracGrid({ ...config, steps: 4 })),
    s8 = error(evolveDiracGrid({ ...config, steps: 8 }));
  const l4 = error(evolveDiracGrid({ ...config, steps: 4, scheme: 'lie' })),
    l8 = error(evolveDiracGrid({ ...config, steps: 8, scheme: 'lie' }));
  assert.ok(s4 / s8 > 3.8 && s4 / s8 < 4.2);
  assert.ok(l4 / l8 > 1.8 && l4 / l8 < 2.2);
  assert.ok(s8 < l8);
});
test('invalid state norm, work budget, phase overflow and size do not return an evolution', () => {
  assert.throws(
    () => evolveDiracGrid({ ...sample, initialReal: Array<number>(8).fill(0) }),
    /normalized/,
  );
  assert.throws(() => evolveDiracGrid({ ...sample, steps: 1000000 }), /budget/);
  assert.throws(() => evolveDiracGrid({ ...sample, kineticSpeed: Number.MAX_VALUE }), /phase/);
  assert.throws(() => evolveDiracGrid({ ...sample, potential: [] }), /model/);
});
