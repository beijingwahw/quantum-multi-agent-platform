import assert from 'node:assert/strict';
import { it } from 'node:test';
import { evaluatePenaltySchedule } from '../src/index.js';
it('selects feasible candidate using explicit tradeoff', () => {
  const r = evaluatePenaltySchedule(
    [{ start: 0, end: 2 }],
    [
      { penalties: [1], feasibility: 0.8, objective: 1, loss: 0.1 },
      { penalties: [2], feasibility: 1, objective: 3, loss: 0.4 },
    ],
    1,
  );
  assert.equal(r.best?.penalties[0], 2);
  assert.equal(r.score, 0.4);
});
it('rejects malformed or incomplete observations', () => {
  assert.equal(
    evaluatePenaltySchedule(
      [{ start: 0, end: 1 }],
      [{ penalties: [], feasibility: 1, objective: 0, loss: 0 }],
      1,
    ).best,
    null,
  );
  assert.throws(() => evaluatePenaltySchedule([], [], 1), /Expected/);
});
