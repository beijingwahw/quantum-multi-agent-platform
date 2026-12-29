import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDirectedCnotResourceSchedule as evaluate,
  type DirectedCnotResourceScheduleRequest,
} from '../src/research/directed-cnot-resource-schedule.js';
const a = { control: 0, target: 1 },
  b = { control: 2, target: 3 };
const fixture: DirectedCnotResourceScheduleRequest = {
  contextId: 'resource-bridge',
  witnessRequest: {
    contextId: 'logical',
    qubits: 4,
    targetRows: ['1000', '1100', '0010', '0001'],
    allowedArcs: [a, b],
    maxGatesPerCandidate: 10,
    maxPreprocessingLayers: 1,
  },
  layers: [[a, b], [b]],
  physicalQubitsPerWire: [9, 9, 16, 16],
  arcResources: [
    {
      ...a,
      qecCycles: 3,
      physicalTwoQubitGates: 8,
      logicalFailureUpperNumerator: 1,
      logicalFailureUpperDenominator: 100,
    },
    {
      ...b,
      qecCycles: 1,
      physicalTwoQubitGates: 2,
      logicalFailureUpperNumerator: 1,
      logicalFailureUpperDenominator: 200,
    },
  ],
  budget: {
    maxPhysicalQubits: 50,
    maxPhysicalTwoQubitGates: 12,
    maxQecCycles: 3,
    maxLogicalFailureNumerator: 1,
    maxLogicalFailureDenominator: 50,
  },
  maxErrorIntegerBits: 128,
};
test('weighted shared-wire ASAP meets a budget that global layer barriers miss', () => {
  const r = evaluate(fixture);
  assert.equal(r.eligible, true);
  assert.equal(r.barrierCycles, '4');
  assert.equal(r.asapCycles, '3');
  assert.equal(r.physicalQubits, '50');
  assert.equal(r.physicalTwoQubitGates, '12');
  assert.equal(r.physicalQubitCycles, '150');
  assert.deepEqual(r.unionFailureUpper, { numerator: '1', denominator: '50' });
  assert.deepEqual(
    r.events.map((e) => [e.start, e.end]),
    [
      ['0', '3'],
      ['0', '1'],
      ['1', '2'],
    ],
  );
});
test('independent resource limits and absent arc evidence refuse promotion', () => {
  const r = evaluate({
    ...fixture,
    budget: {
      ...fixture.budget,
      maxPhysicalQubits: 49,
      maxPhysicalTwoQubitGates: 11,
      maxQecCycles: 2,
      maxLogicalFailureNumerator: 1,
      maxLogicalFailureDenominator: 51,
    },
  });
  assert.deepEqual(r.reasons, [
    'physical-qubits',
    'physical-2Q-gates',
    'qec-cycles',
    'logical-failure-union-bound',
  ]);
  assert.throws(
    () => evaluate({ ...fixture, arcResources: [fixture.arcResources[0]!] }),
    /Missing/,
  );
  assert.throws(() => evaluate({ ...fixture, layers: [[a]].concat([[b]]) }), /valid target/);
});
test('large exact cycle and volume arithmetic does not round through binary64', () => {
  const r = evaluate({
    ...fixture,
    physicalQubitsPerWire: [Number.MAX_SAFE_INTEGER, 9, 16, 16],
    arcResources: fixture.arcResources.map((a) => ({ ...a, qecCycles: Number.MAX_SAFE_INTEGER })),
    budget: {
      ...fixture.budget,
      maxQecCycles: Number.MAX_SAFE_INTEGER,
      maxPhysicalQubits: Number.MAX_SAFE_INTEGER,
    },
  });
  assert.equal(r.asapCycles, (2n * BigInt(Number.MAX_SAFE_INTEGER)).toString());
  assert.equal(
    r.physicalQubitCycles,
    ((BigInt(Number.MAX_SAFE_INTEGER) + 41n) * 2n * BigInt(Number.MAX_SAFE_INTEGER)).toString(),
  );
  assert.equal(r.eligible, false);
});
