import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectiveQpeDeadlineRestarts } from '../src/research/projective-qpe-deadline-restarts.js';
import { verifyProjectiveQpeDeadlineRestarts } from '../src/research/projective-qpe-deadline-restarts-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('early rejected attempt permits another qualified shot within deadline', () => {
  const r = {
    ledger: {
      contextId: 'deadline-test',
      modelDigest: 'declared',
      assumptions: 'diagonal-commuting-filters-iid-restarts' as const,
      levels: [
        { id: 'target', initialMass: f(1, 2), target: true, qpeTargetReadout: f(1) },
        { id: 'other', initialMass: f(1, 2), target: false, qpeTargetReadout: f(0) },
      ],
      preparation: { ticks: 1, physicalQubits: 2 },
      phaseEstimation: { ticks: 3, physicalQubits: 4 },
      filters: [
        {
          id: 'filter',
          resources: { ticks: 1, physicalQubits: 2 },
          survival: [
            { levelId: 'target', probability: f(1) },
            { levelId: 'other', probability: f(0) },
          ],
        },
      ],
      maxRationalBits: 128,
    },
    deadlineTicks: 7,
    maximumAttempts: 3,
    maximumWork: 1000,
    minimumJointSuccess: f(3, 4),
  };
  const p = certifyProjectiveQpeDeadlineRestarts(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.successWithinDeadline, f(3, 4));
  assert.equal(p.certificate.minimumJointSuccessEstablished, true);
  assert.equal(
    verifyProjectiveQpeDeadlineRestarts(r, p).status,
    'verified-projective-QPE-finite-deadline-success',
  );
  assert.equal(
    verifyProjectiveQpeDeadlineRestarts(r, {
      ...p,
      certificate: { ...p.certificate, successWithinDeadline: f(1) },
    }).status,
    'proof-mismatch',
  );
  const short = { ...r, deadlineTicks: 6 };
  assert.deepEqual(
    certifyProjectiveQpeDeadlineRestarts(short).certificate?.successWithinDeadline,
    f(1, 2),
  );
});
