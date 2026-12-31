import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedLogicalRecoveryPlan,
  type CertifiedLogicalRecoveryPlanSelectionRequest,
} from '../src/research/certified-logical-recovery-plan-selection.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const make = (d: number, logicalMask: number) => ({
  codeVectors: [basis(d, 0), basis(d, logicalMask)],
  physicalUnitary: flip(d, logicalMask),
  intendedLogicalUnitary: flip(2, 1),
  postGateNoise: [
    { id: 'I', matrix: flip(d, 0), weight: f(3, 4) },
    { id: 'ancilla-X', matrix: flip(d, 1), weight: f(1, 4) },
  ],
  maxRationalBits: 256,
  maxWork: 1000000,
});
const ledger = (g: ReturnType<typeof make>) => ({
  assumptions: 'fresh-declared-noise-and-reset-recovery-environment-per-stage' as const,
  gates: [g],
  maxRationalBits: 256,
  maxWork: 2000000,
});
const r: CertifiedLogicalRecoveryPlanSelectionRequest = {
  programs: [
    {
      id: 'logic',
      intendedComposite: flip(2, 1),
      alternatives: [
        {
          id: 'small-slow',
          circuit: ledger(make(4, 2)),
          stageDurationCycles: [3],
          residentDataQubits: 2,
        },
        {
          id: 'large-fast',
          circuit: ledger(make(8, 4)),
          stageDurationCycles: [1],
          residentDataQubits: 3,
        },
      ],
    },
  ],
  otherResidentQubits: 0,
  maxTotalDeclaredQubits: 6,
  deadlineCycles: 2,
  maxStates: 1000,
  maxTransitions: 10000,
  maxCandidateChecks: 4,
  maxWorkPerCandidate: 10000000,
  maxCombinations: 2,
  maxWorkPerCombination: 40000000,
  maxTotalWork: 80000000,
};
test('declared equivalent recovery implementation choice respects deadline before minimum resident resources', () => {
  const fast = selectCertifiedLogicalRecoveryPlan(r);
  assert.equal(fast.status, 'minimum-declared-recovery-plan-certified');
  assert.deepEqual(fast.selected?.alternatives, ['large-fast']);
  const slow = selectCertifiedLogicalRecoveryPlan({ ...r, deadlineCycles: 3 });
  assert.deepEqual(slow.selected?.alternatives, ['small-slow']);
  assert.equal(slow.selected?.plan.minimumTotalDeclaredQubits, 3);
  assert.equal(
    selectCertifiedLogicalRecoveryPlan({ ...r, maxCombinations: 1 }).status,
    'combination-budget-exhausted',
  );
});
