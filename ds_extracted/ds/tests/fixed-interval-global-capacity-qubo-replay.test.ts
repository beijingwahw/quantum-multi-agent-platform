import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityQubo } from '../src/research/fixed-interval-global-capacity-qubo.js';
import { verifyFixedIntervalGlobalCapacityQubo } from '../src/research/fixed-interval-global-capacity-qubo-replay.js';
const r = {
  resources: ['a', 'b'],
  tasks: [
    { id: 'A', start: 0, end: 3, eligible: [{ resource: 'a', value: 7 }] },
    { id: 'B', start: 1, end: 2, eligible: [{ resource: 'b', value: 8 }] },
    { id: 'C', start: 2, end: 3, eligible: [{ resource: 'b', value: 9 }] },
  ],
  maxConcurrent: 1,
  maxPairChecks: 1000,
  maxConflicts: 1000,
  maxExpandedVariables: 20,
  maxExpandedTerms: 1000,
  maxBuildWork: 10000,
};
test('global concurrency QUBO independent proof checks every original active population and exact expanded coefficient', () => {
  const p = compileFixedIntervalGlobalCapacityQubo(r);
  assert.equal(verifyFixedIntervalGlobalCapacityQubo(r, p, 1000, 1000).status, 'verified-exact');
  assert.equal(
    verifyFixedIntervalGlobalCapacityQubo(r, p, 1000, 1).status,
    'polynomial-replay-work-exhausted',
  );
  const slack = structuredClone(p);
  if (slack.certificate === null) throw new Error('missing fixture');
  slack.certificate.constraints[0]!.slack[0]!.weight = 2;
  assert.equal(
    verifyFixedIntervalGlobalCapacityQubo(r, slack, 1000, 1000).status,
    'proof-mismatch',
  );
  const terms = structuredClone(p);
  if (terms.certificate === null) throw new Error('missing fixture');
  terms.certificate.quadratic.pop();
  assert.equal(
    verifyFixedIntervalGlobalCapacityQubo(r, terms, 1000, 1000).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyFixedIntervalGlobalCapacityQubo({ ...r, maxConcurrent: 2 }, p, 1000, 1000).status,
    'proof-mismatch',
  );
});
