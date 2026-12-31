import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectMinimumRecoveryEnvironmentCapacity,
  type MinimumRecoveryEnvironmentCapacityRequest,
} from '../src/research/minimum-recovery-environment-capacity.js';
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
const r: MinimumRecoveryEnvironmentCapacityRequest = {
  programs: [
    { id: 'p0', circuit, stageDurationCycles: [2] },
    { id: 'p1', circuit, stageDurationCycles: [3] },
  ],
  deadlineCycles: 3,
  maxEnvironmentQubits: 4,
  maxStates: 1000,
  maxTransitions: 10000,
  maxCandidateChecks: 4,
  maxWorkPerCandidate: 3000000,
  maxTotalWork: 12000000,
};
test('exact monotonic capacity search distinguishes deadline-constrained minimum and unknown candidate proof', () => {
  const fast = selectMinimumRecoveryEnvironmentCapacity(r);
  assert.equal(fast.status, 'minimum-declared-environment-capacity-certified');
  assert.equal(fast.selected?.environmentQubits, 2);
  assert.equal(fast.selected?.largestExcludedCapacity, 1);
  const slow = selectMinimumRecoveryEnvironmentCapacity({ ...r, deadlineCycles: 5 });
  assert.equal(slow.selected?.environmentQubits, 1);
  assert.equal(
    selectMinimumRecoveryEnvironmentCapacity({ ...r, maxEnvironmentQubits: 1 }).status,
    'no-capacity-within-declared-limit',
  );
  assert.equal(
    selectMinimumRecoveryEnvironmentCapacity({ ...r, maxCandidateChecks: 1 }).status,
    'capacity-search-budget-exhausted',
  );
  assert.equal(
    selectMinimumRecoveryEnvironmentCapacity({ ...r, maxTransitions: 1 }).status,
    'candidate-not-certified',
  );
});
