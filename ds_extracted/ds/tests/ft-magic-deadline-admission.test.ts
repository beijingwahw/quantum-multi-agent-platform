import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectFtMagicDeadlineCohort as select,
  type FtMagicDeadlineRequest,
} from '../src/research/ft-magic-deadline-admission.js';
import { surfaceCode, estimateFtCircuit } from '../src/core/qpu/ft-estimate.js';
const profile = { logicalQubits: 1, couplings: 0, depth: 1 },
  code = surfaceCode(3);
const assumptions = {
  pPhys: 1e-6,
  synthesisEpsilon: 0.5,
  synthesisErrorBoundPerRotation: 0,
  targetCircuitError: 0.1,
  tFactory: { physicalQubits: 4, nsPerT: 1000, epsilonPerT: 0, source: 'synthetic' },
};
const e = estimateFtCircuit(profile, code, assumptions);
const base: FtMagicDeadlineRequest = {
  contextId: 'join',
  programDigest: 'a'.repeat(64),
  profile,
  code,
  assumptions,
  requireDeclaredSynthesisError: true,
  maximumFactories: 32,
  maximumPhysicalQubits: 1000,
  supply: {
    firstAttemptTick: 0,
    periodTicks: 1,
    acceptanceNumerator: 1,
    acceptanceDenominator: 1,
    bufferCapacity: 0,
    initialStored: 0,
    demands: [{ id: 'burst', releaseTick: 0, deadlineTick: 1, states: e.tGatesTotal }],
    maxIntegerBits: 16384,
    maxDpStates: 10000,
    maxTransitions: 100000,
  },
};
test('joint trace requires more cohort capacity than mean-rate estimate', () => {
  const r = select(base);
  assert.ok(r.eligible);
  assert.equal(r.selected?.factories, 7);
  assert.ok(r.selected.factories > r.estimate.factoryCount);
  assert.equal(r.smaller?.meetsBudget, false);
});
test('stochastic miss probability and estimated logical error share one budget', () => {
  const r = select({
    ...base,
    supply: { ...base.supply, acceptanceNumerator: 1, acceptanceDenominator: 5 },
  });
  assert.equal(r.eligible, false);
  assert.ok(r.reasons.includes('deadline-reliability-budget'));
  const bad = select({
    ...base,
    assumptions: { ...assumptions, synthesisErrorBoundPerRotation: 0.1 },
  });
  assert.equal(bad.eligible, false);
  assert.ok(bad.reasons.includes('logical-error-budget'));
});
test('scope, period, exact demand count and physical budget cannot be bypassed', () => {
  const absent = { ...assumptions };
  delete (absent as Partial<typeof assumptions>).synthesisErrorBoundPerRotation;
  assert.ok(
    select({ ...base, assumptions: absent }).reasons.includes('missing-declared-synthesis-budget'),
  );
  assert.throws(
    () =>
      select({
        ...base,
        supply: {
          ...base.supply,
          demands: [{ ...base.supply.demands[0]!, states: e.tGatesTotal - 1 }],
        },
      }),
    /T count/,
  );
  assert.throws(
    () =>
      select({
        ...base,
        assumptions: { ...assumptions, tFactory: { ...assumptions.tFactory, nsPerT: 1001 } },
      }),
    /throughput/,
  );
  assert.ok(
    select({ ...base, maximumPhysicalQubits: e.physicalQubits + 3 }).reasons.includes(
      'physical-qubit-budget',
    ),
  );
});
