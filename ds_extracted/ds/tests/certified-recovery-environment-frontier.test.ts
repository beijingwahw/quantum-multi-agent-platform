import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyRecoveryEnvironmentFrontier,
  type CertifiedRecoveryEnvironmentFrontierRequest,
} from '../src/research/certified-recovery-environment-frontier.js';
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
const r: CertifiedRecoveryEnvironmentFrontierRequest = {
  programs: [
    { id: 'p0', circuit, stageDurationCycles: [2] },
    { id: 'p1', circuit, stageDurationCycles: [3] },
  ],
  maxEnvironmentQubits: 3,
  maxCapacityChecks: 4,
  maxWorkPerCapacity: 3000000,
  maxTotalWork: 12000000,
  maxHorizonCycles: 10,
  maxStates: 1000,
  maxTransitions: 10000,
};
test('complete certified recovery time-space frontier discards dominated capacities and withholds on incomplete proofs', () => {
  const e = certifyRecoveryEnvironmentFrontier(r);
  assert.equal(e.status, 'complete-declared-environment-frontier');
  assert.deepEqual(
    e.frontier?.map((v) => [v.peakEnvironmentQubits, v.makespanCycles]),
    [
      [1, 5],
      [2, 3],
    ],
  );
  assert.equal(
    certifyRecoveryEnvironmentFrontier({ ...r, maxCapacityChecks: 3 }).status,
    'capacity-frontier-budget-exhausted',
  );
  assert.equal(
    certifyRecoveryEnvironmentFrontier({ ...r, maxTransitions: 1 }).status,
    'capacity-proof-unresolved',
  );
});
