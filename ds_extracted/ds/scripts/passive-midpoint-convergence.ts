import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyComplexPassiveMidpointTrajectory as f,
  evaluateScalarDecayCoupling,
} from '../src/research/passive-midpoint.js';
const cases = [2, 4, 8, 16, 32].map((count) => {
  const step = {
    stepSize: { numerator: 1, denominator: count },
    portScale: 1,
    hamiltonian: {
      real: [
        [0, 1],
        [1, 0],
      ],
      imaginary: [
        [0, 0],
        [0, 0],
      ],
    },
    hamiltonianDenominator: 1,
    shiftedLoss: {
      real: [
        [1, 0],
        [0, -1],
      ],
      imaginary: [
        [0, 0],
        [0, 0],
      ],
    },
    lossDenominator: 2,
  };
  return {
    count,
    result: f({
      dimension: 2,
      initialReal: [1, 0],
      initialImaginary: [0, 0],
      initialDenominator: 1,
      steps: Array.from({ length: count }, () => step),
    }),
  };
});
const decayCases = [1, 2, 4, 8].map((decayRoot) => ({
  decayRoot,
  result: evaluateScalarDecayCoupling({
    omega: { numerator: 1, denominator: 1 },
    decayRoot,
    duration: { numerator: 1, denominator: 1 },
    midpointSteps: 32,
    absoluteError: 1e-6,
  }),
}));
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./passive-midpoint-convergence.py', import.meta.url))],
  {
    input: JSON.stringify({ midpoint: cases, decay: decayCases }),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Independent passive midpoint expm comparison failed: ' + (p.error?.message ?? p.stderr),
  );
console.log(p.stdout.trim());
