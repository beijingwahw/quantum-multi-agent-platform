import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  planHigherOrderGibbsResource as f,
  type HigherOrderGibbsResourceRequest,
} from '../src/research/gibbs-chebyshev-certificate.js';
let seed = 195733;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const cases = Array.from({ length: 32 }, (_, trial) => {
  const qubits = 2 + (trial % 3);
  const terms = Array.from({ length: 2 + (trial % 5) }, () => ({
    pauli: Array.from({ length: qubits }, () => 'IXYZ'[draw(4)]!).join(''),
    coefficient: { numerator: draw(7) - 3, denominator: 2 },
  }));
  terms.push({ pauli: 'I'.repeat(qubits), coefficient: { numerator: 9, denominator: 2 } });
  const request: HigherOrderGibbsResourceRequest = {
    qubits,
    terms,
    inverseTemperature: { numerator: 1 + draw(4), denominator: 2 },
    tolerance: { numerator: 1, denominator: 1000000 },
    maxPoissonOrder: 48,
    maxPolynomialDegree: 48,
    maxIntegerBits: 4096,
  };
  return { request, result: f(request) };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./gibbs-chebyshev-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Independent Gibbs polynomial dense replay failed: ' + (p.error?.message ?? p.stderr),
  );
console.log(p.stdout.trim());
