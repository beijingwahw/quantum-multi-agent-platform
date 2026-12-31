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

test('does not compare logical and physical measurement scopes', () => {
  const logical = buildFaultTolerantResourceLedger([
    { name: 'logical', provenance, cost: { ...cost, physicalQubits: 0 } },
  ]);
  const physical = buildFaultTolerantResourceLedger([{ name: 'physical', provenance, cost }]);
  assert.deepEqual(compareFaultTolerantResourceLedgers(logical, physical), {
    comparable: false,
    mismatches: ['measurement-scope'],
    deltas: null,
  });
  const renamed = buildFaultTolerantResourceLedger([
    {
      name: 'backend lowering',
      measurementScope: 'physical',
      provenance,
      cost: { ...cost, physicalQubits: 48 },
    },
  ]);
  assert.equal(compareFaultTolerantResourceLedgers(physical, renamed).deltas?.physicalQubits, -16);
});

test('freezes independent snapshots and rejects inconsistent supplied final cost', () => {
  const source = { ...cost };
  const ledger = buildFaultTolerantResourceLedger([{ name: 'physical', provenance, cost: source }]);
  source.physicalQubits = 1;
  assert.equal(ledger.finalCost.physicalQubits, 64);
  assert.ok(Object.isFrozen(ledger));
  assert.ok(Object.isFrozen(ledger.stages));
  assert.ok(Object.isFrozen(ledger.stages[0]));
  assert.ok(Object.isFrozen(ledger.stages[0]!.cost));
  assert.ok(Object.isFrozen(ledger.stages[0]!.provenance));
  assert.throws(
    () =>
      compareFaultTolerantResourceLedgers(ledger, {
        ...ledger,
        finalCost: { ...cost, physicalQubits: 1 },
      }),
    /final cost does not match/,
  );
});

test('requires precise initial-stage lineage when verifying a supplied ledger snapshot', () => {
  const initial = { ...provenance, executionId: 'logical-run' };
  const ledger = buildFaultTolerantResourceLedger([
    { name: 'logical', provenance: initial, cost },
    {
      name: 'physical',
      provenance: { ...initial, executionId: 'physical-run', compilerVersion: '2.0' },
      cost,
    },
  ]);
  assert.equal(
    compareFaultTolerantResourceLedgers(ledger, { ...ledger, provenance: { ...initial } })
      .comparable,
    true,
  );
  for (const altered of [
    { ...initial, compilerName: 'other' },
    { ...initial, compilerVersion: 'bad-version' },
    { ...initial, generatedAt: '2026-12-25T06:00:01Z' },
    { ...initial, executionId: 'physical-run' },
  ]) {
    assert.throws(
      () => compareFaultTolerantResourceLedgers(ledger, { ...ledger, provenance: altered }),
      /lineage does not match/,
    );
  }
  assert.throws(
    () => compareFaultTolerantResourceLedgers(ledger, { ...ledger, provenance }),
    /lineage does not match/,
  );
});
