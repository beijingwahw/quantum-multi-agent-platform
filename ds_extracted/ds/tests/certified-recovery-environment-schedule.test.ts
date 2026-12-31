import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scheduleCertifiedRecoveryEnvironments,
  type CertifiedRecoveryEnvironmentScheduleRequest,
} from '../src/research/certified-recovery-environment-schedule.js';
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
const r: CertifiedRecoveryEnvironmentScheduleRequest = {
  programs: [
    { id: 'p0', circuit, stageDurationCycles: [2] },
    { id: 'p1', circuit, stageDurationCycles: [3] },
  ],
  sharedEnvironmentQubits: 1,
  maxHorizonCycles: 10,
  maxStates: 1000,
  maxTransitions: 10000,
  maxTotalWork: 3000000,
};
test('shared constructed recovery environment limits exact parallel program makespan and replays qubit cycles', () => {
  const serial = scheduleCertifiedRecoveryEnvironments(r);
  assert.equal(serial.status, 'minimum-declared-makespan-certified');
  assert.equal(serial.schedule?.makespanCycles, 5);
  assert.equal(serial.schedule?.peakEnvironmentQubits, 1);
  assert.equal(serial.schedule?.environmentQubitCycles, 5);
  const parallel = scheduleCertifiedRecoveryEnvironments({ ...r, sharedEnvironmentQubits: 2 });
  assert.equal(parallel.schedule?.makespanCycles, 3);
  assert.equal(parallel.schedule?.peakEnvironmentQubits, 2);
  assert.equal(parallel.schedule?.environmentQubitCycles, 5);
  assert.equal(
    scheduleCertifiedRecoveryEnvironments({ ...r, sharedEnvironmentQubits: 0 }).status,
    'environment-capacity-infeasible',
  );
  assert.equal(
    scheduleCertifiedRecoveryEnvironments({ ...r, maxHorizonCycles: 4 }).status,
    'declared-horizon-infeasible',
  );
  assert.equal(
    scheduleCertifiedRecoveryEnvironments({ ...r, maxTransitions: 1 }).status,
    'schedule-search-budget-exhausted',
  );
});

test('heterogeneous certified stage footprints admit simultaneous one-qubit recovery but serialize two-qubit recovery', () => {
  const one = {
    ...gate,
    codeVectors: [basis(8, 0), basis(8, 4)],
    physicalUnitary: flip(8, 4),
    postGateNoise: [{ id: 'I', matrix: flip(8, 0), weight: f(1, 1) }],
    maxWork: 1000000,
  };
  const two = {
    ...one,
    postGateNoise: [
      { id: 'I', matrix: flip(8, 0), weight: f(3, 4) },
      { id: 'ancilla-X', matrix: flip(8, 1), weight: f(1, 4) },
    ],
  };
  const program = (id: string, gates: Array<typeof one>) => ({
    id,
    circuit: { ...circuit, gates, intendedComposite: flip(2, 0), maxWork: 3000000 },
    stageDurationCycles: [2, 2],
  });
  const e = scheduleCertifiedRecoveryEnvironments({
    ...r,
    programs: [program('p0', [two, one]), program('p1', [one, two])],
    sharedEnvironmentQubits: 2,
    maxTotalWork: 10000000,
  });
  assert.equal(e.status, 'minimum-declared-makespan-certified');
  assert.deepEqual(e.schedule?.stageEnvironmentQubits, [
    [2, 1],
    [1, 2],
  ]);
  assert.equal(e.schedule?.makespanCycles, 6);
  assert.equal(e.schedule?.environmentQubitCycles, 12);
});

test('admissible remaining critical-path and environment-volume bound preserves exhaustive answers and prunes impossible horizon', () => {
  const impossible = { ...r, maxHorizonCycles: 4 };
  const pruned = scheduleCertifiedRecoveryEnvironments(impossible),
    baseline = scheduleCertifiedRecoveryEnvironments({
      ...impossible,
      useRemainingWorkBound: false,
    });
  assert.equal(pruned.status, 'declared-horizon-infeasible');
  assert.equal(baseline.status, 'declared-horizon-infeasible');
  if (
    pruned.status !== 'declared-horizon-infeasible' ||
    baseline.status !== 'declared-horizon-infeasible'
  )
    throw new Error('Expected proven horizon infeasibility');
  assert.equal(pruned.transitions, 0);
  assert.ok(baseline.transitions > pruned.transitions);
  assert.equal(pruned.prunedByAdmissibleHorizonBound, 1);
  for (const capacity of [1, 2, 3]) {
    const a = scheduleCertifiedRecoveryEnvironments({
      ...r,
      sharedEnvironmentQubits: capacity,
      maxHorizonCycles: 5,
    });
    const b = scheduleCertifiedRecoveryEnvironments({
      ...r,
      sharedEnvironmentQubits: capacity,
      maxHorizonCycles: 5,
      useRemainingWorkBound: false,
    });
    assert.equal(a.schedule?.makespanCycles, b.schedule?.makespanCycles);
    assert.ok(
      a.schedule && a.schedule.initialAdmissibleLowerBoundCycles <= a.schedule.makespanCycles,
    );
  }
});
