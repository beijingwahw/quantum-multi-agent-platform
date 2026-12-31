import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedOperationalAdaptationResourcePlan,
  type CertifiedOperationalAdaptationResourcePlanRequest,
} from '../src/research/certified-operational-adaptation-resource-plan.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const swap = Array.from({ length: 16 }, (_, i) =>
  Array.from({ length: 16 }, (_, j) => c(i === (j === 14 ? 1 : j === 1 ? 14 : j) ? 1 : 0)),
);
const post = [
  { id: 'target-I', matrix: flip(16, 0), weight: { numerator: 3, denominator: 4 } },
  { id: 'target-X', matrix: flip(16, 2), weight: { numerator: 1, denominator: 4 } },
];
const common = {
  declaredResourceCost: 1,
  transport: { candidateId: 'clean', preparedAncilla: [c(1), c(0)], physicalUnitary: swap },
  postTransportNoise: post,
  declaredResidentDataQubits: 4,
  declaredRecoveryCycles: 1,
};
const r: CertifiedOperationalAdaptationResourcePlanRequest = {
  adaptation: {
    originalCode: [basis(8, 0), basis(8, 7)],
    combinedErrors: [
      { id: 'I', family: 'existing', matrix: flip(8, 0) },
      { id: 'X1', family: 'existing', matrix: flip(8, 1) },
      { id: 'X2X3', family: 'new', matrix: flip(8, 6) },
    ],
    ancillaryErrorModels: [{ addedQubits: 1, errors: [{ id: 'I', matrix: flip(2, 0) }] }],
    candidates: [{ id: 'clean', addedQubits: 1, codeVectors: [basis(16, 0), basis(16, 1)] }],
    maxWork: 100000,
    maxRationalBits: 256,
  },
  preTransportNoise: [
    { id: 'source-I', matrix: flip(8, 0), weight: { numerator: 1, denominator: 1 } },
  ],
  alternatives: [
    { ...common, id: 'fast', declaredSwitchWorkspaceQubits: 4, declaredSwitchCycles: 1 },
    { ...common, id: 'slow', declaredSwitchWorkspaceQubits: 0, declaredSwitchCycles: 3 },
  ],
  maxTransportWork: 100000,
  maxSwitchWork: 300000,
  maxSpanWork: 100000,
  maxRecoveryWork: 2000000,
  maxCompositionWork: 1000000,
  maxAdaptedRecoveryWork: 5000000,
  maxWorkPerCandidate: 10000000,
  maxCandidateChecks: 2,
  maxTotalWork: 20000000,
  otherResidentQubits: 0,
  maxTotalDeclaredQubits: 8,
  deadlineCycles: 2,
};
test('certified operational switch resource selection charges separate switch and recovery phases under deadline', () => {
  const fast = selectCertifiedOperationalAdaptationResourcePlan(r);
  assert.equal(fast.status, 'minimum-declared-operational-resource-plan-certified');
  assert.equal(fast.selected?.id, 'fast');
  assert.equal(fast.selected?.peakDeclaredQubits, 8);
  assert.equal(fast.selected?.makespanCycles, 2);
  const slow = selectCertifiedOperationalAdaptationResourcePlan({ ...r, deadlineCycles: 4 });
  assert.equal(slow.selected?.id, 'slow');
  assert.ok(slow.selected && slow.selected.peakDeclaredQubits < 8);
  assert.equal(
    selectCertifiedOperationalAdaptationResourcePlan({ ...r, maxTotalDeclaredQubits: 5 }).status,
    'no-declared-operational-resource-plan-feasible',
  );
});
