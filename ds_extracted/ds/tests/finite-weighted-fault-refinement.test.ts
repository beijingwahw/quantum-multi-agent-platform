import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyFiniteWeightedFaultRefinement,
  type FiniteWeightedFaultRefinementRequest,
} from '../src/research/finite-weighted-fault-refinement.js';
import { verifyFiniteWeightedFaultRefinement } from '../src/research/finite-weighted-fault-refinement-replay.js';
import type { FiniteWeightedFaultProfileRequest } from '../src/research/finite-weighted-undetected-fault-profile.js';
const f = (weights: number[]): FiniteWeightedFaultProfileRequest => ({
  detectorBitCount: 0,
  effectBitCount: 1,
  groups: weights.map((weight, i) => ({
    id: 'g' + i,
    events: [{ id: 'x', detector: '', effect: '1', weight }],
  })),
  maximumTransitions: 1000,
  maximumStates: 10,
  maximumIndependentAssignments: 1000,
  maximumIndependentWork: 10000,
});
const model = (profile: FiniteWeightedFaultProfileRequest) => ({
  declaredIdealMapDigest: 'a'.repeat(64),
  orderedEffectIds: ['logical-X'],
  profile,
});
test('noisy weighted specification allows same cheaper effect, ideal counterpart does not', () => {
  const r: FiniteWeightedFaultRefinementRequest = {
      candidate: model(f([2])),
      specification: model(f([1])),
      exclusiveWeightThreshold: 3,
    },
    p = certifyFiniteWeightedFaultRefinement(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.candidateFaultBoundedBySpecification.holds, true);
  assert.equal(p.certificate.specificationFaultBoundedByCandidate.holds, false);
  assert.equal(p.certificate.faultEquivalentOnDeclaredModel, false);
  assert.deepEqual(p.certificate.specificationFaultBoundedByCandidate.firstViolation, {
    effect: '1',
    sourceMinimumWeight: '1',
    targetMinimumWeight: '2',
    sourceWitness: [{ groupId: 'g0', eventId: 'x' }],
  });
  assert.equal(
    verifyFiniteWeightedFaultRefinement(r, p).status,
    'verified-finite-weighted-fault-refinement',
  );
  const ideal = { ...r, specification: model(f([])) },
    q = certifyFiniteWeightedFaultRefinement(ideal);
  assert.equal(q.certificate?.candidateFaultBoundedBySpecification.holds, false);
  assert.equal(
    q.certificate?.candidateFaultBoundedBySpecification.firstViolation?.targetMinimumWeight,
    null,
  );
  const strict = certifyFiniteWeightedFaultRefinement({ ...ideal, exclusiveWeightThreshold: 2 });
  assert.equal(strict.certificate?.faultEquivalentOnDeclaredModel, true);
  const full = certifyFiniteWeightedFaultRefinement({ ...ideal, exclusiveWeightThreshold: null });
  assert.equal(full.certificate?.candidateFaultBoundedBySpecification.holds, false);
  assert.equal(
    certifyFiniteWeightedFaultRefinement({
      ...r,
      specification: { ...r.specification, declaredIdealMapDigest: 'b'.repeat(64) },
    }).certificate,
    null,
  );
  const tampered = structuredClone(p);
  tampered.certificate.faultEquivalentOnDeclaredModel = true;
  assert.equal(verifyFiniteWeightedFaultRefinement(r, tampered).status, 'proof-mismatch');
});
test('truncated profile may only support comparison at no larger threshold', () => {
  const r: FiniteWeightedFaultRefinementRequest = {
    candidate: model({ ...f([2]), exclusiveProfileWeightThreshold: 2 }),
    specification: model({ ...f([1]), exclusiveProfileWeightThreshold: 2 }),
    exclusiveWeightThreshold: 3,
  };
  assert.equal(
    certifyFiniteWeightedFaultRefinement(r).status,
    'weighted-fault-refinement-profile-threshold-withheld',
  );
  const q = { ...r, exclusiveWeightThreshold: 2 },
    p = certifyFiniteWeightedFaultRefinement(q);
  assert.equal(
    verifyFiniteWeightedFaultRefinement(q, p).status,
    'verified-finite-weighted-fault-refinement',
  );
  assert.equal(p.certificate?.candidateFaultBoundedBySpecification.holds, true);
});
