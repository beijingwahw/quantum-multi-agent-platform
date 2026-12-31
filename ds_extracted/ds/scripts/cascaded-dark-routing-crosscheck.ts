import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  designCascadedDarkRouting as design,
  certifyCascadedDarkRouting as flow,
} from '../src/research/cascaded-dark-routing.js';
let seed = 18431;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const cases = Array.from({ length: 32 }, (_, trial) => {
  const n = 3 + (trial % 4);
  const weights = Array.from({ length: n - 1 }, () => 1 + draw(9)),
    denominator = weights.reduce((a, b) => a + b, 0);
  const request = {
    initialFirstCoupling: { numerator: 1, denominator: 10 + draw(40) },
    finalResidualFirstNode: { numerator: 1, denominator: 10 + draw(40) },
    downstreamDistribution: weights.map((numerator) => ({ numerator, denominator })),
    maxIntegerBits: 2048,
  };
  const designed = design(request);
  const trajectory = flow({
    initialCouplingMasses: designed.initialCouplingMasses,
    oddsMultiplier: designed.oddsMultiplier,
    maxIntegerBits: 2048,
  });
  return { request, designed, trajectory };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./cascaded-dark-routing-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Independent cascaded dissipative ODE replay failed: ' + (p.error?.message ?? p.stderr),
  );
console.log(p.stdout.trim());
