import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  synthesizeFiniteDistributedCnotRegion,
  type FiniteDistributedCnotRegionSynthesisRequest,
} from '../src/research/finite-distributed-cnot-region-synthesis.js';
import { verifyFiniteDistributedCnotRegionSynthesis } from '../src/research/finite-distributed-cnot-region-synthesis-replay.js';
test('exact weighted regional CNOT search removes redundant cross-QPU gates and verifies minimum cost', () => {
  const r: FiniteDistributedCnotRegionSynthesisRequest = {
    qubitCount: 3,
    placement: ['A', 'B', 'B'],
    gates: [
      { control: 0, target: 1 },
      { control: 1, target: 2 },
      { control: 1, target: 2 },
      { control: 0, target: 1 },
    ],
    remoteGatePenalty: 9,
    maximumStates: 1000,
    maximumTransitions: 10000,
  };
  const p = synthesizeFiniteDistributedCnotRegion(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.originalCost, 22);
  assert.equal(p.certificate.selectedCost, 0);
  assert.deepEqual(p.certificate.replacement, []);
  assert.equal(
    verifyFiniteDistributedCnotRegionSynthesis(r, p).status,
    'verified-declared-distributed-CNOT-region-synthesis',
  );
  const q = synthesizeFiniteDistributedCnotRegion({ ...r, gates: [{ control: 0, target: 1 }] });
  assert.equal(q.certificate?.selectedCost, 10);
  assert.equal(
    synthesizeFiniteDistributedCnotRegion({
      ...r,
      gates: [{ control: 0, target: 1 }],
      maximumTransitions: 1,
    }).certificate,
    null,
  );
});
test('64 seeded three-wire weighted regional searches match independent exact cost layers', () => {
  let seed = 47985;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 64; i++) {
    const r = {
        qubitCount: 3,
        placement: ['A', 'B', 'A'],
        gates: Array.from({ length: 1 + rand(8) }, () => {
          const control = rand(3);
          return { control, target: (control + 1 + rand(2)) % 3 };
        }),
        remoteGatePenalty: rand(8),
        maximumStates: 1000,
        maximumTransitions: 10000,
      },
      p = synthesizeFiniteDistributedCnotRegion(r);
    assert.equal(
      verifyFiniteDistributedCnotRegionSynthesis(r, p).status,
      'verified-declared-distributed-CNOT-region-synthesis',
    );
  }
});
