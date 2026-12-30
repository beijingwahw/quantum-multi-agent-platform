import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCommutingQep } from '../src/research/commuting-qep.js';

let seed = 137;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const cases = Array.from({ length: 64 }, () => {
  const qubits = 1 + draw(3),
    flipMask = 1 + draw((1 << qubits) - 1);
  const masks = Array.from({ length: (1 << qubits) - 1 }, (_, j) => j + 1).filter(
    (m) => (m & flipMask).toString(2).replace(/0/g, '').length % 2 === 1,
  );
  const terms = masks.map((zMask, j) => ({
    zMask,
    id: String(j),
    coefficient: (draw(21) - 10) / 10,
  }));
  const r = {
    qubits,
    flipMask,
    terms,
    outputId: '0',
    rounds: 1 + draw(7),
    coupling: (1 + draw(10)) / 10,
    ancillaGap: (1 + draw(20)) / 10,
    interactionTime: (1 + draw(20)) / 10,
    probeHalfWidth: 0.2,
    maxWork: 100000,
  };
  return { r, result: evaluateCommutingQep(r) };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./commuting-qep-dense-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error('Independent QEP dense oracle failed: ' + (p.error?.message ?? p.stderr));
console.log(p.stdout.trim());
