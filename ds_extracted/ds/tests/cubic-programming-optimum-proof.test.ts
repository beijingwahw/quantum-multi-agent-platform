import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  quadratizeCubicBoolean as quad,
  type CubicBooleanQuadratizationRequest,
} from '../src/research/cubic-boolean-quadratization.js';
import { certifyCubicProgrammingOptimum as certify } from '../src/research/cubic-programming-optimum-proof.js';
const reduction: CubicBooleanQuadratizationRequest = {
  contextId: 'optimum',
  variables: ['x', 'y'],
  objectiveSense: 'minimize',
  terms: [
    { variables: [0], coefficient: 1 },
    { variables: [1], coefficient: 2 },
  ],
  maxWork: 1000,
};
const q = {
  programming: {
    reduction,
    reductionDigest: quad(reduction).contextDigest,
    scaleNumerator: 1,
    scaleDenominator: 1,
    maxAbsLinear: 100,
    maxAbsQuadratic: 100,
  },
  maxAssignments: 10,
  maxWork: 10000,
};
test('strict auxiliary validity alone does not ensure rounded optimum containment', () => {
  const a = certify(q);
  assert.equal(a.originalDistinctGap, '1');
  assert.equal(a.gapEnvelopeProvesContainment, true);
  assert.equal(a.exactCensusProvesContainment, true);
  const b = certify({ ...q, programming: { ...q.programming, scaleDenominator: 10 } });
  assert.equal(b.programmedOptimumCount, 4);
  assert.equal(b.originalOptimumCount, 1);
  assert.equal(b.exactCensusProvesContainment, false);
  assert.equal(b.gapEnvelopeProvesContainment, false);
});
test('cubic exact and nontrivial rounded programs certify using logical-only enumeration', () => {
  const r = {
    ...reduction,
    variables: ['a', 'b', 'c', 'd'],
    terms: [
      { variables: [0, 1, 2], coefficient: 5 },
      { variables: [0, 1, 3], coefficient: -7 },
    ],
  };
  const p = { ...q.programming, reduction: r, reductionDigest: quad(r).contextDigest };
  const a = certify({ ...q, programming: p, maxAssignments: 16 });
  assert.equal(a.assignments, 16);
  assert.equal(a.exactCensusProvesContainment, true);
  const b = certify({
    ...q,
    programming: { ...p, scaleNumerator: 3, scaleDenominator: 4 },
    maxAssignments: 16,
  });
  assert.equal(b.exactCensusProvesContainment, true);
  assert.throws(() => certify({ ...q, programming: p, maxAssignments: 8 }), /enumeration/);
});
