import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freezeQaoaHeldoutObjective as freeze,
  auditQaoaHeldoutObjective as audit,
  type QaoaHeldoutObjectivePlan,
  type QaoaHeldoutShotCohort,
} from '../src/research/qaoa-heldout-objective-gate.js';
const plan: QaoaHeldoutObjectivePlan = {
  contextId: 'QAOA-geometry',
  objective: { denominator: 1, fields: [1], couplings: [] },
  baselineId: 'baseline',
  proposals: [
    { id: 'baseline', angles: [0, 0] },
    { id: 'candidate', angles: [1, 1] },
  ],
  frozenTick: 10,
  radiusNumerator: 1,
  radiusDenominator: 10,
  minImprovementNumerator: 1,
  minImprovementDenominator: 10,
  maximumFailureNumerator: 1,
  maximumFailureDenominator: 10,
};
const digest = freeze(plan).planDigest;
const cohort = (proposalId: string, bits: string, shots = 1000): QaoaHeldoutShotCohort => ({
  proposalId,
  planDigest: digest,
  executionId: proposalId,
  evidenceOrigin: 'synthetic',
  firstShotTick: 11,
  shots,
  outcomes: [{ bits, count: shots }],
});
const assumption = 'independent-fresh-complete-shots-within-each-frozen-proposal' as const;
test('exact all-state range and complete finite shot confidence gate confirm strictly separated held-out objectives', () => {
  assert.deepEqual(freeze(plan).minimumEnergy, { numerator: '-1', denominator: '1' });
  const result = audit({
    plan,
    assumption,
    cohorts: [cohort('baseline', '0'), cohort('candidate', '1')],
  });
  assert.equal(result.confidenceQualified, true);
  assert.deepEqual(result.jointFailureUpper, { numerator: '1', denominator: '20' });
  assert.equal(result.rows[1]?.improvementCertified, true);
  assert.deepEqual(result.rows[1]?.certifiedImprovementLower, { numerator: '8', denominator: '5' });
  assert.equal(result.rows[0]?.improvementCertified, false);
  const low = audit({
    plan,
    assumption,
    cohorts: [cohort('baseline', '0', 10), cohort('candidate', '1', 10)],
  });
  assert.equal(low.confidenceQualified, false);
  assert.equal(low.rows[1]?.improvementCertified, false);
});
test('no postselection, reused shots, post-hoc angles or mixed evidence provenance are admitted', () => {
  const valid = [cohort('baseline', '0'), cohort('candidate', '1')];
  assert.throws(
    () => audit({ plan, assumption, cohorts: [valid[0]!, { ...valid[1]!, shots: 1001 }] }),
    /population mismatch/,
  );
  assert.throws(
    () =>
      audit({
        plan,
        assumption,
        cohorts: [valid[0]!, { ...valid[1]!, executionId: valid[0]!.executionId }],
      }),
    /reused/,
  );
  assert.throws(
    () =>
      audit({
        plan: { ...plan, proposals: [plan.proposals[0]!, { id: 'candidate', angles: [2, 2] }] },
        assumption,
        cohorts: valid,
      }),
    /mismatched/,
  );
  assert.throws(
    () =>
      audit({
        plan,
        assumption,
        cohorts: [valid[0]!, { ...valid[1]!, evidenceOrigin: 'measured' }],
      }),
    /mismatched/,
  );
});
test('coordinate-zero-first signed Ising histogram is recomputed exactly, not supplied as an energy claim', () => {
  const p = {
    ...plan,
    objective: {
      denominator: 2,
      fields: [2, -1],
      couplings: [{ left: 0, right: 1, numerator: 3 }],
    },
  };
  const d = freeze(p).planDigest;
  const result = audit({
    plan: p,
    assumption,
    cohorts: [
      {
        ...cohort('baseline', '00'),
        planDigest: d,
        outcomes: [
          { bits: '00', count: 500 },
          { bits: '10', count: 500 },
        ],
      },
      {
        ...cohort('candidate', '01'),
        planDigest: d,
        outcomes: [
          { bits: '01', count: 250 },
          { bits: '11', count: 750 },
        ],
      },
    ],
  });
  assert.deepEqual(result.rows[0]?.mean, { numerator: '-1', denominator: '2' });
  assert.deepEqual(result.rows[1]?.mean, { numerator: '3', denominator: '4' });
});
