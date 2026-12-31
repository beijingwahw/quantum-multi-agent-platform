import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCssSignedCliffordPreservation,
  type CssSignedCliffordGate,
} from '../src/research/css-signed-clifford-preservation.js';
import { verifyCssSignedCliffordPreservation } from '../src/research/css-signed-clifford-preservation-replay.js';
test('48 seeded signed Clifford circuits including Y, Sdg, CX, CZ and SWAP match independent Pauli-word conjugation', () => {
  let seed = 0x657297;
  const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    },
    gates = ['h', 's', 'sdg', 'x', 'y', 'z', 'cx', 'cz', 'swap'] as const;
  for (let fixture = 0; fixture < 48; fixture++) {
    const n = 4,
      layers = Array.from({ length: 12 }, () => {
        const gate = gates[(next() >>> 24) % gates.length]!,
          a = (next() >>> 16) % n,
          b = (a + 1 + ((next() >>> 16) % (n - 1))) % n;
        const op: CssSignedCliffordGate = {
          gate,
          qubits: ['cx', 'cz', 'swap'].includes(gate) ? [a, b] : [a],
        };
        return [op];
      });
    // [[4,2,2]] code with +XXXX and +ZZZZ stabilizers.
    const model = { qubits: n, xChecks: ['1111'], zChecks: ['1111'], layers, maximumWork: 10000 },
      proof = certifyCssSignedCliffordPreservation(model),
      replay = verifyCssSignedCliffordPreservation(model, proof);
    assert.equal(
      replay.status,
      'verified-CSS-signed-Clifford-preservation',
      JSON.stringify({ fixture, model, proof, replay }),
    );
  }
});
