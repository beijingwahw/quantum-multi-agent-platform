import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyRecoveryDurationRobustness,
  type CertifiedRecoveryDurationRobustnessRequest,
} from '../src/research/certified-recovery-duration-robustness.js';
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
const r: CertifiedRecoveryDurationRobustnessRequest = {
  programs: [
    {
      id: 'p0',
      circuit,
      stageDurations: [{ nominalCycles: 2, upperCycles: 3 }],
      residentDataQubits: 2,
    },
    {
      id: 'p1',
      circuit,
      stageDurations: [{ nominalCycles: 3, upperCycles: 4 }],
      residentDataQubits: 2,
    },
  ],
  otherResidentQubits: 0,
  maxTotalDeclaredQubits: 6,
  deadlineCycles: 5,
  maxStates: 1000,
  maxTransitions: 10000,
  maxCandidateChecks: 4,
  maxWorkPerCandidate: 3000000,
  maxWorkPerPlan: 12000000,
  maxCombinedWork: 24000000,
};
test('upper-duration fixed reservations give minimum declared robust resource plan, not nominal capacity', () => {
  const e = certifyRecoveryDurationRobustness(r);
  assert.equal(e.status, 'minimum-declared-robust-recovery-plan-certified');
  assert.equal(e.nominal?.plan?.minimumTotalDeclaredQubits, 5);
  assert.equal(e.robust?.plan?.minimumTotalDeclaredQubits, 6);
  assert.equal(e.robust?.plan?.makespanCycles, 4);
  assert.equal(
    certifyRecoveryDurationRobustness({ ...r, maxTotalDeclaredQubits: 5 }).status,
    'no-capacity-within-declared-limit',
  );
  assert.equal(
    certifyRecoveryDurationRobustness({ ...r, maxCombinedWork: 1 }).status,
    'combined-plan-budget-exhausted',
  );
});
