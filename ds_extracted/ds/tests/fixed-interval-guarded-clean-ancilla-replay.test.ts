import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGuardedCleanAncillaSweep } from '../src/research/fixed-interval-guarded-clean-ancilla-compile.js';
import { verifyFixedIntervalGuardedCleanAncillaSweep } from '../src/research/fixed-interval-guarded-clean-ancilla-replay.js';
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
  maxCleanAncillas: 2,
};
test('independent conjunction replay proves exact guarded rotation and every clean ancilla restoration', () => {
  const p = compileFixedIntervalGuardedCleanAncillaSweep(r),
    v = verifyFixedIntervalGuardedCleanAncillaSweep(r, p, 100);
  assert.equal(v.status, 'verified-exact-logical');
  assert.equal(v.certificate?.ancillasRestored, true);
  assert.equal(v.certificate?.gateReplayWork, 64);
  assert.equal(
    verifyFixedIntervalGuardedCleanAncillaSweep(r, p, 1).status,
    'gate-replay-work-exhausted',
  );
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  const g = bad.certificate.segments[0]!.gates;
  g[g.length - 4] = { kind: 'ccx', first: 1, second: 3, target: 4 };
  assert.equal(verifyFixedIntervalGuardedCleanAncillaSweep(r, bad, 100).status, 'proof-mismatch');
  const badPhase = structuredClone(p);
  if (badPhase.certificate === null) throw new Error('missing fixture');
  const f = badPhase.certificate.segments[0]!.gates;
  const j = f.findIndex((x) => x.kind === 'rz');
  f[j] = { kind: 'rz', target: 0, anglePiNumerator: -1, anglePiDenominator: 4 };
  assert.equal(
    verifyFixedIntervalGuardedCleanAncillaSweep(r, badPhase, 100).status,
    'proof-mismatch',
  );
});
