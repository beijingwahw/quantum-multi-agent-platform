import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDifferentialExecutionGate } from '../src/research/compiler-ablation.js';

const profile = { depth: 20, twoQubitGates: 40, gateErrorRate: 0.01, t1Ms: 120 };
const budget = { maxDepth: 20, maxTwoQubitGates: 40, maxGateErrorRate: 0.02, minT1Ms: 100 };

test('admits a circuit inside all declared differential-test bounds', () => {
  assert.deepEqual(evaluateDifferentialExecutionGate(profile, budget), {
    eligible: true,
    reasons: [],
  });
});

test('reports every static risk that blocks hardware-shot allocation', () => {
  const result = evaluateDifferentialExecutionGate(
    { depth: 21, twoQubitGates: 41, gateErrorRate: 0.03, t1Ms: 80 },
    budget,
  );
  assert.deepEqual(result.reasons, ['depth', 'two-qubit-gates', 'gate-error-rate', 'T1']);
  assert.equal(result.eligible, false);
});

test('rejects fractional or out-of-domain static measurements', () => {
  assert.throws(
    () => evaluateDifferentialExecutionGate({ ...profile, depth: 1.5 }, budget),
    /depth must be a safe non-negative integer/,
  );
  assert.throws(
    () => evaluateDifferentialExecutionGate({ ...profile, gateErrorRate: 1.1 }, budget),
    /gateErrorRate must be within \[0, 1\]/,
  );
  assert.throws(
    () => evaluateDifferentialExecutionGate({ ...profile, t1Ms: 0 }, budget),
    /t1Ms must be finite and positive/,
  );
});
