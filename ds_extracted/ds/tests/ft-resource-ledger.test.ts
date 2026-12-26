import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFaultTolerantResourceLedger,
  compareFaultTolerantResourceLedgers,
} from '../src/research/ft-resource-ledger.js';

const provenance = {
  programDigest: 'sha256:program',
  compilerName: 'logical-compiler',
  compilerVersion: '1.0.0',
  targetId: 'surface-code-test',
  gateBasis: 'Clifford+T',
  generatedAt: '2026-12-25T06:00:00Z',
  evidenceOrigin: 'simulated' as const,
};
const cost = {
  logicalQubits: 4,
  physicalQubits: 64,
  tGates: 12,
  physicalTwoQubitGates: 120,
  qecCycles: 8,
  rusAttempts: 0,
  postselectionDiscardRate: 0.01,
  successProbability: 0.99,
};

test('builds a ledger from provenance-compatible lowering stages', () => {
  const ledger = buildFaultTolerantResourceLedger([
    { name: 'logical', provenance, cost: { ...cost, physicalQubits: 0 } },
    { name: 'physical', provenance: { ...provenance, compilerVersion: '1.1.0' }, cost },
  ]);
  assert.equal(ledger.stages.length, 2);
  assert.equal(ledger.finalCost.physicalQubits, 64);
});

test('rejects duplicate stages and invalid compiler snapshots', () => {
  assert.throws(
    () =>
      buildFaultTolerantResourceLedger([
        { name: 'logical', provenance, cost },
        { name: 'logical', provenance, cost },
      ]),
    /Duplicate FT resource stage/,
  );
  assert.throws(
    () =>
      buildFaultTolerantResourceLedger([
        { name: 'physical', provenance, cost: { ...cost, tGates: 1.5 } },
      ]),
    /Invalid fault-tolerant resource: tGates/,
  );
});

test('does not compare ledgers with drifted target or evidence origin', () => {
  const left = buildFaultTolerantResourceLedger([{ name: 'physical', provenance, cost }]);
  const right = buildFaultTolerantResourceLedger([
    {
      name: 'physical',
      provenance: { ...provenance, targetId: 'other-target' },
      cost,
    },
  ]);
  const result = compareFaultTolerantResourceLedgers(left, right);
  assert.equal(result.comparable, false);
  assert.deepEqual(result.mismatches, ['target']);
  assert.equal(result.deltas, null);
});

test('returns artifact-derived deltas for comparable ledgers', () => {
  const left = buildFaultTolerantResourceLedger([{ name: 'physical', provenance, cost }]);
  const right = buildFaultTolerantResourceLedger([
    {
      name: 'physical',
      provenance: { ...provenance, compilerName: 'optimizer' },
      cost: { ...cost, tGates: 9 },
    },
  ]);
  const result = compareFaultTolerantResourceLedgers(left, right);
  assert.equal(result.comparable, true);
  assert.equal(result.deltas?.tGates, -3);
  assert.equal(result.deltas?.physicalQubits, 0);
});
