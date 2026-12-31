import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeTwoActionRobustBellChoice,
  type TwoActionRobustObliviousBellChoiceRequest,
} from '../src/research/two-action-robust-oblivious-bell-choice.js';
import { verifyTwoActionRobustBellChoice } from '../src/research/two-action-robust-oblivious-bell-choice-replay.js';
import { optimizeFiniteObliviousRobustBellGame } from '../src/research/finite-oblivious-robust-bell-game.js';
import { verifyFiniteObliviousRobustBellGame } from '../src/research/finite-oblivious-robust-bell-game-replay.js';
import { compileFiniteRobustBellChoiceTicketArtifact } from '../src/core/qpu/finite-robust-bell-choice-ticket-artifact.js';
import { verifyFiniteRobustBellChoiceTicketArtifact } from '../src/core/qpu/finite-robust-bell-choice-ticket-artifact-replay.js';
function generator(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) % n;
  };
}
const frac = (numerator: number, denominator: number) => ({ numerator, denominator });
test('seeded exact Bell conditional two-action and general primal-dual minimax agree for 64 distinct bounded declared models', () => {
  const next = generator(0xc550a91);
  for (let trial = 0; trial < 64; trial++) {
    const a = { id: 'A', ticks: 1, physicalQubits: 1 },
      b = { id: 'B', ticks: 1 + next(3), physicalQubits: 1 + next(2) };
    const scenarios = Array.from({ length: 1 + next(5) }, (_, i) => ({
      id: 's' + i,
      successByAction: [frac(next(11), 10), frac(next(11), 10)] as const,
    }));
    const model: TwoActionRobustObliviousBellChoiceRequest = {
      actions: [a, b],
      scenarios,
      maximumTicks: 1 + next(3),
      maximumQubitTicks: 1 + next(6),
      maximumPhysicalQubits: 1 + next(2),
      scenarioSelection: next(2) ? 'oblivious-to-random-ticket' : 'can-observe-random-ticket',
      maxRationalBits: 256,
    };
    const two = optimizeTwoActionRobustBellChoice(model),
      generalRequest = { ...model, maximumBasisCombinations: 10000, maximumSolveWork: 100000 },
      general = optimizeFiniteObliviousRobustBellGame(generalRequest);
    assert.ok(two.certificate, 'two-action trial ' + trial);
    assert.ok(general.certificate, 'general trial ' + trial);
    assert.deepEqual(
      two.certificate.obliviousWorstScenarioGuarantee,
      general.certificate.obliviousWorstScenarioGuarantee,
      'oblivious trial ' + trial,
    );
    assert.deepEqual(
      two.certificate.ticketAwareWorstScenarioGuarantee,
      general.certificate.ticketAwareWorstScenarioGuarantee,
      'ticket-aware trial ' + trial,
    );
    assert.deepEqual(
      two.certificate.selectedWorstScenarioGuarantee,
      general.certificate.selectedWorstScenarioGuarantee,
      'selected trial ' + trial,
    );
    assert.equal(
      verifyTwoActionRobustBellChoice(model, two).status,
      'verified-two-action-robust-Bell-choice',
      'two replay ' + trial,
    );
    assert.equal(
      verifyFiniteObliviousRobustBellGame(generalRequest, general).status,
      'verified-finite-oblivious-robust-Bell-game',
      'general replay ' + trial,
    );
    const ticketRequest = { game: generalRequest, maximumTicketDenominator: 1000000 },
      ticket = compileFiniteRobustBellChoiceTicketArtifact(ticketRequest);
    assert.ok(ticket.certificate, 'ticket trial ' + trial);
    assert.equal(
      verifyFiniteRobustBellChoiceTicketArtifact(ticketRequest, ticket).status,
      'verified-finite-robust-Bell-ticket-artifact',
      'ticket replay ' + trial,
    );
  }
});
