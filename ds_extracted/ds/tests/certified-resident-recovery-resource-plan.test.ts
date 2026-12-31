import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyResidentRecoveryResourcePlan,
  type CertifiedResidentRecoveryResourcePlanRequest,
} from '../src/research/certified-resident-recovery-resource-plan.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const gate = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  physicalUnitary: flip(4, 2),
  intendedLogicalUnitary: flip(2, 1),
  postGateNoise: [
    { id: 'I', matrix: flip(4, 0), weight: f(3, 4) },
    { id: 'ancilla-X', matrix: flip(4, 1), weight: f(1, 4) },
  ],
  maxRationalBits: 256,
  maxWork: 100000,
};
const circuit = {
  assumptions: 'fresh-declared-noise-and-reset-recovery-environment-per-stage' as const,
  gates: [gate],
  intendedComposite: flip(2, 1),
  maxRationalBits: 256,
  maxWork: 1000000,
};
const r: CertifiedResidentRecoveryResourcePlanRequest = {
  programs: [
    { id: 'p0', circuit, stageDurationCycles: [2], residentDataQubits: 2 },
    { id: 'p1', circuit, stageDurationCycles: [3], residentDataQubits: 2 },
  ],
  otherResidentQubits: 0,
  maxTotalDeclaredQubits: 6,
  deadlineCycles: 3,
  maxStates: 1000,
  maxTransitions: 10000,
  maxCandidateChecks: 4,
  maxWorkPerCandidate: 3000000,
  maxTotalWork: 12000000,
};
test('resident data and constructed recovery capacity jointly give exact declared deadline footprint and qubit cycles', () => {
  const e = certifyResidentRecoveryResourcePlan(r);
  assert.equal(e.status, 'minimum-declared-resident-resource-plan-certified');
  assert.equal(e.plan?.minimumTotalDeclaredQubits, 6);
  assert.equal(e.plan?.declaredQubitCycles, 17);
  const slow = certifyResidentRecoveryResourcePlan({
    ...r,
    maxTotalDeclaredQubits: 5,
    deadlineCycles: 5,
  });
  assert.equal(slow.plan?.minimumTotalDeclaredQubits, 5);
  assert.equal(slow.plan?.declaredQubitCycles, 25);
  assert.equal(
    certifyResidentRecoveryResourcePlan({ ...r, maxTotalDeclaredQubits: 3 }).status,
    'resident-budget-infeasible',
  );
  assert.throws(
    () =>
      certifyResidentRecoveryResourcePlan({
        ...r,
        programs: [{ ...r.programs[0]!, residentDataQubits: 1 }],
      }),
    /contain/,
  );
});
