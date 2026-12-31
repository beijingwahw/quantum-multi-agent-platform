import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalConflictQubo } from '../src/research/fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from '../src/research/fixed-interval-conflict-qubo-replay.js';
const r = {
  resources: ['a', 'b'],
  tasks: [
    {
      id: 'A',
      start: 0,
      end: 2,
      eligible: [
        { resource: 'a', value: 8 },
        { resource: 'b', value: 2 },
      ],
    },
    { id: 'B', start: 1, end: 3, eligible: [{ resource: 'a', value: 5 }] },
    { id: 'C', start: 2, end: 3, eligible: [{ resource: 'a', value: -1 }] },
  ],
  maxPairChecks: 100,
  maxConflicts: 100,
};
test('independent QUBO proof replay reconstructs all original linear and conflict terms', () => {
  const x = compileFixedIntervalConflictQubo(r);
  const p = verifyFixedIntervalConflictQubo(r, x, 100);
  assert.equal(p.status, 'verified-exact');
  assert.equal(p.certificate?.conflicts, 3);
  assert.equal(verifyFixedIntervalConflictQubo(r, x, 1).status, 'replay-work-exhausted');
  const bad = structuredClone(x);
  if (bad.certificate === null) throw new Error('missing test fixture');
  bad.certificate.conflicts[0]!.coefficient = '0';
  assert.equal(verifyFixedIntervalConflictQubo(r, bad, 100).status, 'proof-mismatch');
  const missing = structuredClone(x);
  if (missing.certificate === null) throw new Error('missing test fixture');
  missing.certificate.conflicts.pop();
  assert.equal(verifyFixedIntervalConflictQubo(r, missing, 100).status, 'proof-mismatch');
  const linear = structuredClone(x);
  if (linear.certificate === null) throw new Error('missing test fixture');
  linear.certificate.variables[0]!.linearCoefficient = '-9';
  assert.equal(verifyFixedIntervalConflictQubo(r, linear, 100).status, 'proof-mismatch');
});

test('a proof for unrestricted resource concurrency cannot be replayed as a restrictive global-cap model', () => {
  const x = compileFixedIntervalConflictQubo(r);
  assert.equal(
    verifyFixedIntervalConflictQubo({ ...r, maxConcurrent: 1 }, x, 100).status,
    'proof-mismatch',
  );
});
