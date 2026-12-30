import test from 'node:test';
import assert from 'node:assert/strict';
import { compareAssignmentPenaltyAblation as compare } from '../src/research/assignment-penalty-ablation.js';
import { evaluateAssignmentPenaltyEnvelope } from '../src/research/assignment-penalty-envelope.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 2,
  penaltyCapacity: 2,
};
const req = {
  additiveTolerance: 0.2,
  maxIntegerPenalty: 100,
  maxStates: 65536,
  maxCompiledVerifications: 8,
  includeLexicographic: true,
  lexicographicMaxWork: 100000,
  lexicographicMaxWeightedSolves: 8,
};
test('a tied invalid configured ground state is correctly separated by frozen same-instance critical and frontier arms', () => {
  const r = compare(p, req);
  assert.equal(r.status, 'compared');
  assert.equal(p.penaltyOneHot, 2);
  const configured = r.arms.find((x) => x.name === 'configured')!,
    uniform = r.arms.find((x) => x.name === 'uniform-critical')!,
    frontier = r.arms.find((x) => x.name === 'dyadic-frontier')!;
  assert.equal(configured.compiledToleranceCertified, false);
  assert.equal(uniform.penaltyOneHot, 3);
  assert.equal(uniform.compiledToleranceCertified, true);
  assert.equal(frontier.compiledToleranceCertified, true);
  assert.equal(frontier.penaltyCapacity, 0);
  for (const a of r.arms) {
    if (a.status !== 'evaluated' || a.penaltyOneHot === null || a.penaltyCapacity === null)
      continue;
    const independent = evaluateAssignmentPenaltyEnvelope({
      ...p,
      penaltyOneHot: a.penaltyOneHot,
      penaltyCapacity: a.penaltyCapacity,
    });
    assert.equal(independent.bestFeasibleWelfareNumerator, r.hardBestWelfareNumerator);
    assert.equal(independent.compiledConfiguredMarginNumerator, a.compiledMarginNumerator);
  }
});
test('fractional hard objective excludes only the integer method and preserves duplicate-model identity', () => {
  const fractional = { ...p, weights: [[0.3, 1.1]], penaltyOneHot: 0, penaltyCapacity: 0 };
  const r = compare(fractional, req);
  assert.equal(r.arms.find((x) => x.name === 'zero')?.sameCompiledModelAs, 'configured');
  assert.equal(
    r.arms.find((x) => x.name === 'integer-lexicographic')?.status,
    'outside-integer-domain',
  );
  assert.equal(r.arms.find((x) => x.name === 'dyadic-frontier')?.compiledToleranceCertified, true);
  assert.equal(compare(fractional, { ...req, maxStates: 1 }).status, 'budget-exhausted');
});
