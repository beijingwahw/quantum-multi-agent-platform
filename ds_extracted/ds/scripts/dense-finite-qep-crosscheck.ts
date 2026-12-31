import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateDenseFiniteQep as f } from '../src/research/dense-finite-qep.js';
let seed = 91;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const cases = Array.from({ length: 48 }, () => {
  const qubits = 1 + draw(3),
    flipPauli = 'X' + 'YZ'.repeat(qubits).slice(0, qubits - 1);
  const all = Array.from({ length: 4 ** qubits }, (_, j) => {
    let x = j,
      p = '';
    for (let k = 0; k < qubits; k++) {
      p += 'IXYZ'[x % 4];
      x = Math.floor(x / 4);
    }
    return p;
  }).filter(
    (p) =>
      Array.from(p).reduce(
        (v, c, i) => v + (c !== 'I' && flipPauli[i] !== 'I' && c !== flipPauli[i] ? 1 : 0),
        0,
      ) %
        2 !==
      0,
  );
  const terms = all.filter(() => draw(2) === 0).slice(0, 8);
  if (!terms.length) terms.push(all[0]!);
  const r = {
    qubits,
    flipPauli,
    terms: terms.map((pauli, j) => ({ id: String(j), pauli, coefficient: (draw(41) - 20) / 10 })),
    outputId: '0',
    rounds: 1 + draw(6),
    coupling: (1 + draw(20)) / 10,
    ancillaGap: (1 + draw(20)) / 10,
    interactionTime: (1 + draw(20)) / 10,
    probeHalfWidth: 0.25,
  };
  return { r, result: f(r) };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./dense-finite-qep-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error('Independent finite QEP crosscheck failed: ' + (p.error?.message ?? p.stderr));
console.log(p.stdout.trim());
