import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditPairedMediation as audit,
  type PairedMediationRequest,
} from '../src/research/paired-mediation-identifiability.js';
const base: PairedMediationRequest = {
  contextId: 'linear',
  testSetDigest: 'a'.repeat(64),
  baselinePipelineDigest: 'b'.repeat(64),
  candidatePipelineDigest: 'c'.repeat(64),
  mediatorIds: ['S', 'I'],
  outcomeDenominator: 1,
  maxIntegerBits: 4096,
  rows: Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    baselineOutcomeNumerator: 3 * i,
    candidateOutcomeNumerator: 3 * i + 5,
    baselineMediatorNumerators: [i, 2 * i],
    candidateMediatorNumerators: [i + 1, 2 * (i + 1)],
  })),
};
const s = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('collinear mediator attributions are not separately identified even when aggregate is', () => {
  const r = audit(base);
  assert.equal(r.withinArmRank, 1);
  assert.equal(r.kernelDimension, 1);
  assert.deepEqual(r.averageTotalEffect, s(5));
  assert.deepEqual(r.modelBasedTotalIndirect, s(3));
  assert.deepEqual(r.modelBasedDirect, s(2));
  assert.deepEqual(
    r.mediators.map((x) => x.contribution),
    [null, null],
  );
  assert.equal(r.algebraicReconstructionIsValidation, false);
  assert.equal(r.nonparametricCausalIdentification, 'not-established');
});
test('within-arm constant mediators with between-arm shift do not identify even total attribution', () => {
  const r = audit({
    ...base,
    rows: base.rows.map((v) => ({
      ...v,
      baselineMediatorNumerators: [0, 0],
      candidateMediatorNumerators: [1, 2],
    })),
  });
  assert.equal(r.withinArmRank, 0);
  assert.equal(r.aggregateIdentifiedWithinModel, false);
  assert.equal(r.modelBasedTotalIndirect, null);
  assert.equal(r.mediators[0]!.coordinateRangesOverlap, false);
});
test('full rank FWL recovers finite descriptive coefficients and model contrast exactly', () => {
  const r = audit({
    ...base,
    rows: Array.from({ length: 6 }, (_, i) => {
      const x = i % 3,
        y = Math.floor(i / 3);
      return {
        id: String(i),
        baselineOutcomeNumerator: 3 * x - 2 * y,
        candidateOutcomeNumerator: 3 * (x + 1) - 2 * (y + 2) + 5,
        baselineMediatorNumerators: [x, y],
        candidateMediatorNumerators: [x + 1, y + 2],
      };
    }),
  });
  assert.equal(r.withinArmRank, 2);
  assert.deepEqual(r.modelBasedTotalIndirect, s(-1));
  assert.deepEqual(r.modelBasedDirect, s(5));
  assert.deepEqual(r.averageTotalEffect, s(4));
  assert.deepEqual(
    r.mediators.map((x) => x.contribution),
    [s(3), s(-4)],
  );
  assert.throws(
    () => audit({ ...base, rows: [base.rows[0]!, base.rows[0]!] }),
    /paired mediation row/,
  );
});
