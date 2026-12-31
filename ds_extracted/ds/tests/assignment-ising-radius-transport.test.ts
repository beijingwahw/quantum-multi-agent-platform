import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toIsing, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { certifyAssignmentIsingRadiusTransport } from '../src/research/assignment-ising-radius-transport.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[0, 0]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 0,
};
const source = toIsing(p),
  target = {
    ...source,
    h: source.h.map((v) => v / 4),
    J: new Map([...source.J].map(([k, v]) => [k, v / 4])),
    offset: source.offset / 4 + 3,
  };
const r = {
  mode: 'hard-optimality' as const,
  additiveTolerance: 0,
  maxStates: 16,
  maxPairWork: 1000,
  target,
  downscaleExponent: 2,
  requestedTargetRadius: 0.125,
};
test('exact uniform rescaling transports the strict robust radius and ignores an explicit constant offset shift', () => {
  const e = certifyAssignmentIsingRadiusTransport(p, r);
  assert.equal(e.status, 'target-radius-certified');
  const c = e.targetCeiling!;
  assert.equal(BigInt(c.numerator) * 4n, BigInt(c.denominator) * (1n << 1074n));
  assert.equal(
    certifyAssignmentIsingRadiusTransport(p, { ...r, requestedTargetRadius: 0.25 }).status,
    'target-radius-not-certified',
  );
  assert.equal(
    certifyAssignmentIsingRadiusTransport(p, {
      ...r,
      target: { ...target, h: [0.001, ...target.h.slice(1)] },
    }).status,
    'target-coefficients-not-exactly-scaled',
  );
  assert.equal(
    certifyAssignmentIsingRadiusTransport(p, { ...r, target: { ...target, J: new Map() } }).status,
    'target-coefficients-not-exactly-scaled',
  );
});
