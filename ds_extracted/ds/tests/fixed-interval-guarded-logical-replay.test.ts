import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGuardedLogicalSweep } from '../src/research/fixed-interval-guarded-logical-compile.js';
import { verifyFixedIntervalGuardedLogicalSweep } from '../src/research/fixed-interval-guarded-logical-replay.js';
const r = {
  resources: ['a'],
  tasks: Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 1,
    eligible: [{ resource: 'a', value: i }],
  })),
  order: [0, 1, 2, 3],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
};
test('independent symbolic parity replay verifies all 72 gates and rejects altered exact angle or control', () => {
  const p = compileFixedIntervalGuardedLogicalSweep(r);
  const result = verifyFixedIntervalGuardedLogicalSweep(r, p, 100);
  assert.equal(result.status, 'verified-exact-logical');
  assert.equal(result.certificate?.gateReplayWork, 72);
  assert.equal(
    verifyFixedIntervalGuardedLogicalSweep(r, p, 1).status,
    'gate-replay-work-exhausted',
  );
  const wrong = structuredClone(p);
  if (wrong.certificate === null) throw new Error('missing fixture');
  wrong.certificate.segments[0]!.gates[1] = { kind: 'rz', target: 0, anglePiDenominator: '2' };
  assert.equal(verifyFixedIntervalGuardedLogicalSweep(r, wrong, 100).status, 'proof-mismatch');
  const control = structuredClone(p);
  if (control.certificate === null) throw new Error('missing fixture');
  const gates = control.certificate.segments[0]!.gates;
  const j = gates.findIndex((g) => g.kind === 'cx');
  gates[j] = { kind: 'cx', target: 0, control: 0 };
  assert.equal(verifyFixedIntervalGuardedLogicalSweep(r, control, 100).status, 'proof-mismatch');
});
