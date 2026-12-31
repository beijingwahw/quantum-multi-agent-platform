import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyFiniteFeedbackEngineEnvelope,
  type FiniteFeedbackEngineEnvelopeRequest,
} from '../src/research/finite-feedback-engine-envelope.js';
import { verifyFiniteFeedbackEngineEnvelope } from '../src/research/finite-feedback-engine-envelope-replay.js';
test('declared feedback timing box admits one robust task and two possible tasks at exact endpoints', () => {
  const r: FiniteFeedbackEngineEnvelopeRequest = {
    engines: [{ id: 'e', availableTick: { lower: 0, upper: 0 } }],
    jobs: [
      {
        id: 'A',
        recordReadyTick: { lower: 0, upper: 0 },
        worstCaseServiceTicks: { lower: 1, upper: 2 },
        deadlineTick: { lower: 3, upper: 3 },
        eligibleEngineIds: ['e'],
      },
      {
        id: 'B',
        recordReadyTick: { lower: 0, upper: 0 },
        worstCaseServiceTicks: { lower: 1, upper: 2 },
        deadlineTick: { lower: 3, upper: 3 },
        eligibleEngineIds: ['e'],
      },
    ],
    maximumStates: 100,
    maximumTransitions: 1000,
    maximumIndependentWork: 1000,
  };
  const p = certifyFiniteFeedbackEngineEnvelope(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.robustAdmittedCount, 1);
  assert.equal(p.certificate.possibleAdmittedCount, 2);
  assert.deepEqual(p.certificate.robustAdmissionVector, [true, false]);
  assert.equal(
    verifyFiniteFeedbackEngineEnvelope(r, p).status,
    'verified-declared-feedback-engine-timing-box-envelope',
  );
  const bad = structuredClone(p);
  bad.certificate.robustAdmittedCount = 2;
  assert.equal(verifyFiniteFeedbackEngineEnvelope(r, bad).status, 'proof-mismatch');
});
