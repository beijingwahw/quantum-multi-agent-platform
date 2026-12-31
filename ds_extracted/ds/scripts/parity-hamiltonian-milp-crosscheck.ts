import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyParityHamiltonian,
  simulateParityLrQaoa,
  type ParityHamiltonianRequest,
} from '../src/research/parity-hamiltonian-benchmark.js';
interface Bound {
  status: 'optimal' | 'unresolved';
  energy?: number;
  bits?: string;
  wallClockMs: number;
}
interface Artifact {
  solverVersion: string;
  minimum: Bound;
  maximum: Bound;
}
const script = fileURLToPath(new URL('./parity-hamiltonian-milp.py', import.meta.url));
let seed = 0x6105928;
function rng(n: number) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
}
function energy(q: ParityHamiltonianRequest, bits: string) {
  if (bits.length !== q.qubits || !/^[01]+$/.test(bits))
    throw new Error('Invalid MILP bit witness');
  return q.terms.reduce(
    (e, t) =>
      e +
      ([...t.support].filter((x, i) => x === '1' && bits[i] === '1').length % 2
        ? -t.coefficient
        : t.coefficient),
    0,
  );
}
const rows = [];
for (let i = 0; i < 16; i++) {
  const n = 3 + rng(5),
    q: ParityHamiltonianRequest = {
      contextId: 'parity-milp-' + i,
      qubits: n,
      terms: Array.from({ length: 4 + rng(9) }, (_, j) => ({
        id: String(j),
        support: Array.from({ length: n }, () => String(rng(2))).join(''),
        coefficient: rng(7) - 3 || 1,
      })),
    };
  const model = certifyParityHamiltonian(q);
  if (model.status !== 'complete')
    throw new Error('Small independent GF2 reference did not finish');
  const proc = spawnSync(process.env.PYTHON ?? 'python', [script], {
    input: JSON.stringify(q),
    encoding: 'utf8',
    timeout: 30000,
  });
  if (proc.error || proc.status !== 0) throw new Error(proc.error?.message ?? proc.stderr);
  const a = JSON.parse(proc.stdout) as Artifact;
  if (
    a.minimum.status !== 'optimal' ||
    a.maximum.status !== 'optimal' ||
    a.minimum.energy !== model.energyMin ||
    a.maximum.energy !== model.energyMax ||
    energy(q, a.minimum.bits!) !== a.minimum.energy ||
    energy(q, a.maximum.bits!) !== a.maximum.energy
  )
    throw new Error('Independent XOR MILP witness/range mismatch');
  const options = { model: q, layers: 2, deltaGamma: 0.31, deltaBeta: 0.52 };
  const direct = simulateParityLrQaoa({ ...options, costImplementation: 'direct' }),
    mcm = simulateParityLrQaoa({ ...options, costImplementation: 'mcm' });
  const tv =
    direct.probabilities.reduce((sum, p, j) => sum + Math.abs(p - mcm.probabilities[j]!), 0) / 2;
  if (tv > 1e-10) throw new Error('Noiseless dynamic branch comparison mismatch');
  rows.push({
    modelDigest: model.modelDigest,
    rank: model.rank,
    min: model.energyMin,
    max: model.energyMax,
    uniformRatio: model.uniformApproximationRatio,
    directRatio: direct.approximationRatio,
    mcmRatio: mcm.approximationRatio,
    tv,
    solverVersion: a.solverVersion,
    milpMinWallClockMs: a.minimum.wallClockMs,
    milpMaxWallClockMs: a.maximum.wallClockMs,
  });
}
console.log(
  JSON.stringify(
    {
      cases: rows.length,
      verifiedExtrema: rows.length * 2,
      maximumTv: Math.max(...rows.map((r) => r.tv)),
      nonHalfUniform: rows.filter(
        (r) => r.uniformRatio !== null && Math.abs(r.uniformRatio - 0.5) > 1e-12,
      ).length,
      scope:
        'synthetic signed parity models, exact GF2 bounds + independent numerical MILP witnesses and noiseless simulations; not hardware performance evidence',
      rows,
    },
    null,
    2,
  ),
);
