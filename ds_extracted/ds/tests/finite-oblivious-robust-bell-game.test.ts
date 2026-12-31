import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFiniteObliviousRobustBellGame,
  type FiniteObliviousRobustBellGameRequest,
} from '../src/research/finite-oblivious-robust-bell-game.js';
import { verifyFiniteObliviousRobustBellGame } from '../src/research/finite-oblivious-robust-bell-game-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r: FiniteObliviousRobustBellGameRequest = {
  actions: ['A', 'B', 'C'].map((id) => ({ id, ticks: 1, physicalQubits: 1 })),
  scenarios: ['A', 'B', 'C'].map((id, i) => ({
    id,
    successByAction: Array.from({ length: 3 }, (_, j) => f(i === j ? 1 : 0)),
  })),
  maximumTicks: 1,
  maximumQubitTicks: 1,
  maximumPhysicalQubits: 1,
  scenarioSelection: 'oblivious-to-random-ticket',
  maximumBasisCombinations: 10000,
  maximumSolveWork: 100000,
  maxRationalBits: 256,
};
test('three-action common observation minimax exact uniform one-third and independently verified dual certificate', () => {
  const p = optimizeFiniteObliviousRobustBellGame(r);
  assert.ok(p.certificate);
  const third = { numerator: '1', denominator: '3' };
  assert.deepEqual(p.certificate.obliviousActionProbabilities, [third, third, third]);
  assert.deepEqual(p.certificate.dualScenarioProbabilities, [third, third, third]);
  assert.deepEqual(p.certificate.obliviousWorstScenarioGuarantee, third);
  assert.deepEqual(p.certificate.ticketAwareWorstScenarioGuarantee, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyFiniteObliviousRobustBellGame(r, p).status,
    'verified-finite-oblivious-robust-Bell-game',
  );
  const bad = structuredClone(p);
  bad.certificate.dualScenarioProbabilities[0]!.numerator = '2';
  assert.equal(verifyFiniteObliviousRobustBellGame(r, bad).status, 'proof-mismatch');
  const q = { ...r, actions: [...r.actions.slice(0, 2), { ...r.actions[2]!, physicalQubits: 2 }] };
  const restricted = optimizeFiniteObliviousRobustBellGame(q);
  assert.deepEqual(restricted.certificate?.obliviousActionProbabilities[2], {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyFiniteObliviousRobustBellGame(q, restricted).status,
    'verified-finite-oblivious-robust-Bell-game',
  );
  assert.equal(
    optimizeFiniteObliviousRobustBellGame({ ...r, maximumBasisCombinations: 1 }).status,
    'finite-Bell-game-work-withheld',
  );
});
