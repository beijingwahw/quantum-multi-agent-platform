import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteRobustBellChoiceTicketArtifact,
  type FiniteRobustBellChoiceTicketArtifactRequest,
} from '../src/core/qpu/finite-robust-bell-choice-ticket-artifact.js';
import {
  verifyFiniteRobustBellChoiceTicketArtifact,
  resolveVerifiedFiniteRobustBellTicket,
} from '../src/core/qpu/finite-robust-bell-choice-ticket-artifact-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r: FiniteRobustBellChoiceTicketArtifactRequest = {
  game: {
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
  },
  maximumTicketDenominator: 10,
};
test('exact robust conditional mixture ticket ranges independently replay and resolve caller tickets only', () => {
  const p = compileFiniteRobustBellChoiceTicketArtifact(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.ticketDenominator, 3);
  assert.deepEqual(
    p.certificate.ranges.map((x) => [x.actionId, x.startInclusive, x.endExclusive]),
    [
      ['A', 0, 1],
      ['B', 1, 2],
      ['C', 2, 3],
    ],
  );
  assert.equal(
    verifyFiniteRobustBellChoiceTicketArtifact(r, p).status,
    'verified-finite-robust-Bell-ticket-artifact',
  );
  assert.equal(resolveVerifiedFiniteRobustBellTicket(r, p, 1).certificate?.action.actionId, 'B');
  assert.throws(() => resolveVerifiedFiniteRobustBellTicket(r, p, 3), /outside/);
  const bad = structuredClone(p);
  bad.certificate.ranges[0]!.endExclusive = 2;
  assert.equal(verifyFiniteRobustBellChoiceTicketArtifact(r, bad).status, 'proof-mismatch');
  assert.equal(
    compileFiniteRobustBellChoiceTicketArtifact({ ...r, maximumTicketDenominator: 2 }).status,
    'finite-Bell-ticket-denominator-withheld',
  );
  const aware = {
      ...r,
      game: { ...r.game, scenarioSelection: 'can-observe-random-ticket' as const },
    },
    q = compileFiniteRobustBellChoiceTicketArtifact(aware);
  assert.equal(q.certificate?.ticketDenominator, 1);
});
