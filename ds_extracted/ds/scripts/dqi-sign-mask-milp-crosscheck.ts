import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { optimizeDqiSignMask, type DqiSignMaskRequest } from '../src/research/dqi-sign-mask.js';
let seed = 0x40258;
const rand = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
const script = fileURLToPath(new URL('./parity-hamiltonian-milp.py', import.meta.url));
const rows = [];
for (let trial = 0; trial < 16; trial++) {
  const n = 3 + (trial % 3),
    labels = Array.from({ length: 8 + (trial % 3) }, (_, i) => ({
      label: i.toString(2).padStart(n, '0'),
      diagonalEnergy: rand(7) - 3,
    })).slice(0, 1 << n);
  const couplings = labels
    .flatMap((_, i) =>
      labels.slice(i + 1).map((_, j) => ({ left: i, right: i + j + 1, energy: rand(9) - 4 })),
    )
    .filter((e) => e.energy !== 0);
  const r: DqiSignMaskRequest = {
    qubits: n,
    labels,
    couplings,
    polynomial: [1, trial % 2 ? 1 : -1],
    maxExactWalshWork: 100000,
  };
  const raw = labels.map((l) => r.polynomial[0]! + r.polynomial[1]! * l.diagonalEnergy),
    norm = raw.reduce((s, v) => s + v * v, 0);
  if (norm === 0) throw new Error('Unexpected zero trial vector');
  const dstar = Math.min(...labels.map((l) => l.diagonalEnergy)),
    delta = raw.reduce((s, v, i) => s + v * v * (labels[i]!.diagonalEnergy - dstar), 0);
  const groups = new Map<number, number>();
  for (const e of couplings) {
    const g = parseInt(labels[e.left]!.label, 2) ^ parseInt(labels[e.right]!.label, 2);
    groups.set(g, (groups.get(g) ?? 0) + 2 * raw[e.left]! * raw[e.right]! * e.energy);
  }
  const terms = [...groups]
    .filter(([, c]) => c !== 0)
    .map(([g, c], i) => ({ id: 'g' + i, support: g.toString(2).padStart(n, '0'), coefficient: c }));
  const actual = optimizeDqiSignMask(r);
  let e = 0,
    solverVersion = 'zero-character-trivial';
  if (terms.length) {
    const proc = spawnSync(process.env.PYTHON ?? 'python', [script], {
      input: JSON.stringify({ qubits: n, terms }),
      encoding: 'utf8',
      timeout: 30000,
    });
    if (proc.error || proc.status !== 0) throw new Error(proc.error?.message ?? proc.stderr);
    const external = JSON.parse(proc.stdout) as {
      solverVersion: string;
      minimum: { status: string; energy: number; bits: string };
    };
    assert.equal(external.minimum.status, 'optimal');
    solverVersion = external.solverVersion;
    e = external.minimum.energy;
    const witness = terms.reduce(
      (v, t) =>
        v +
        t.coefficient *
          ([...t.support].filter((x, i) => x === '1' && external.minimum.bits[i] === '1').length % 2
            ? -1
            : 1),
      0,
    );
    assert.equal(witness, e);
  }
  const optimum = actual.exactMinimumRelativeEnergy!;
  assert.equal(
    BigInt(optimum.numerator) * BigInt(norm),
    BigInt(delta + e) * BigInt(optimum.denominator),
  );
  rows.push({
    trial,
    n,
    rank: actual.characterRank,
    groups: terms.length,
    solverVersion,
    relativeEnergy: optimum,
  });
}
console.log(JSON.stringify({ cases: rows.length, agreement: rows.length, rows }, null, 2));
