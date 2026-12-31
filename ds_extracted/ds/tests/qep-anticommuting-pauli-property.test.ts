import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search.js';
import { verifyQepAnticommutingPauliSearch } from '../src/research/qep-anticommuting-pauli-search-replay.js';
test('64 seeded affine and inconsistent QEP coupling models agree with direct word census under heterogeneous axis costs', () => {
  let seed = 0xa0e21;
  const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    },
    axes = 'IXYZ';
  for (let fixture = 0; fixture < 64; fixture++) {
    const n = 1 + (fixture % 4),
      count = 1 + (next() % 8),
      variableTerms = Array.from({ length: count }, (_, i) => ({
        id: 't' + i,
        pauli: Array.from({ length: n }, () => axes[(next() >>> 28) & 3]!).join(''),
      })),
      cost = () => {
        const draw = (next() >>> 24) % 7;
        return draw === 0 ? null : draw;
      },
      model = {
        qubits: n,
        variableTerms,
        axisCosts: Array.from({ length: n }, () => ({ X: cost(), Y: cost(), Z: cost() })),
        maximumCandidates: 4 ** n,
      },
      proof = certifyQepAnticommutingPauliSearch(model),
      replay = verifyQepAnticommutingPauliSearch({ model, maximumFullPauliWords: 4 ** n }, proof);
    assert.ok(
      replay.status === 'verified-QEP-anticommutation-complete-census' ||
        replay.status === 'verified-QEP-anticommutation-inconsistent',
      JSON.stringify({ fixture, model, proof, replay }),
    );
  }
});
