import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluatePhaseOraclePrecision,
  type PhaseOraclePrecisionRequest,
} from '../src/research/phase-oracle-precision-ledger.js';
const fixture: PhaseOraclePrecisionRequest = {
  contextId: 'oracle',
  programDigest: 'program',
  branchModel: 'classical-exclusive-paths',
  entry: 'root',
  errorDenominator: 10000,
  maxErrorUnits: 200,
  maxQueries: 120,
  stages: [
    {
      id: 'root',
      calls: [{ kind: 'controlled-evolution', count: 10, errorUnitsPerCall: 1 }],
      next: ['long', 'inaccurate'],
    },
    {
      id: 'long',
      calls: [{ kind: 'controlled-inverse', count: 100, errorUnitsPerCall: 1 }],
      next: ['merge'],
    },
    {
      id: 'inaccurate',
      calls: [{ kind: 'evolution', count: 2, errorUnitsPerCall: 100 }],
      next: ['merge'],
    },
    { id: 'merge', calls: [{ kind: 'guide', count: 5, errorUnitsPerCall: 2 }], next: [] },
  ],
};
test('independent worst-case query and error paths bound adaptive branches and merges', () => {
  const r = evaluatePhaseOraclePrecision(fixture);
  assert.equal(r.status, 'precision-budget');
  assert.equal(r.worstCaseQueries, '115');
  assert.equal(r.worstCaseErrorUnits, '220');
  assert.deepEqual(r.queryWitness, ['root', 'long', 'merge']);
  assert.deepEqual(r.precisionWitness, ['root', 'inaccurate', 'merge']);
  assert.equal(
    evaluatePhaseOraclePrecision({ ...fixture, maxQueries: 114, maxErrorUnits: 220 }).status,
    'query-budget',
  );
  assert.equal(
    evaluatePhaseOraclePrecision({ ...fixture, maxErrorUnits: 220 }).status,
    'within-budget',
  );
});
test('rejects a restart cycle and unreachable stages rather than using an expected cost as proof', () => {
  const restart = fixture.stages.map((s) => (s.id === 'merge' ? { ...s, next: ['root'] } : s));
  assert.throws(() => evaluatePhaseOraclePrecision({ ...fixture, stages: restart }), /entry|cycle/);
  assert.throws(
    () =>
      evaluatePhaseOraclePrecision({
        ...fixture,
        stages: [...fixture.stages, { id: 'unknown', calls: [], next: [] }],
      }),
    /unreachable/,
  );
});
test('exact integer ledger preserves counts and error products beyond safe binary64', () => {
  const r = evaluatePhaseOraclePrecision({
    ...fixture,
    entry: 'one',
    stages: [
      {
        id: 'one',
        calls: [{ kind: 'guide-inverse', count: Number.MAX_SAFE_INTEGER, errorUnitsPerCall: 10 }],
        next: ['two'],
      },
      {
        id: 'two',
        calls: [{ kind: 'inverse', count: Number.MAX_SAFE_INTEGER, errorUnitsPerCall: 10 }],
        next: [],
      },
    ],
  });
  assert.equal(r.worstCaseQueries, (2n * BigInt(Number.MAX_SAFE_INTEGER)).toString());
  assert.equal(r.worstCaseErrorUnits, (20n * BigInt(Number.MAX_SAFE_INTEGER)).toString());
  assert.equal(r.status, 'both-budgets');
});

test('zero-cost suffixes retain complete terminal witnesses', () => {
  const r = evaluatePhaseOraclePrecision({
    ...fixture,
    stages: [
      ...fixture.stages.map((s) => (s.id === 'merge' ? { ...s, next: ['end'] } : s)),
      { id: 'end', calls: [], next: [] },
    ],
  });
  assert.equal(r.queryWitness.at(-1), 'end');
  assert.equal(r.precisionWitness.at(-1), 'end');
});

test('ledger identity binds the declared program and is invariant to DAG input order', () => {
  const a = evaluatePhaseOraclePrecision(fixture);
  const b = evaluatePhaseOraclePrecision({
    ...fixture,
    stages: [...fixture.stages].reverse().map((s) => ({ ...s, next: [...s.next].reverse() })),
  });
  assert.equal(a.ledgerDigest, b.ledgerDigest);
  assert.notEqual(
    a.ledgerDigest,
    evaluatePhaseOraclePrecision({ ...fixture, maxErrorUnits: 201 }).ledgerDigest,
  );
  assert.throws(
    () =>
      evaluatePhaseOraclePrecision({
        ...fixture,
        branchModel: 'coherent-branch-depth' as 'classical-exclusive-paths',
      }),
    /context/,
  );
});

test('bounded DAG longest paths agree with independent exhaustive terminal path enumeration', () => {
  let state = 37;
  const rng = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % n;
  };
  for (let trial = 0; trial < 40; trial++) {
    const stages = Array.from({ length: 7 }, (_, i) => ({
      id: String(i),
      calls: [{ kind: 'evolution' as const, count: rng(10), errorUnitsPerCall: rng(10) }],
      next: Array.from({ length: 6 - i }, (_, j) => j + i + 1)
        .filter((j) => j === i + 1 || rng(3) === 0)
        .map(String),
    }));
    const byId = new Map(stages.map((s) => [s.id, s]));
    let maxQueries = -1,
      maxError = -1;
    const visit = (id: string, queries: number, error: number) => {
      const stage = byId.get(id)!;
      const call = stage.calls[0]!;
      queries += call.count;
      error += call.count * call.errorUnitsPerCall;
      if (stage.next.length === 0) {
        maxQueries = Math.max(maxQueries, queries);
        maxError = Math.max(maxError, error);
      } else for (const next of stage.next) visit(next, queries, error);
    };
    visit('0', 0, 0);
    const report = evaluatePhaseOraclePrecision({ ...fixture, entry: '0', stages });
    assert.equal(report.worstCaseQueries, String(maxQueries));
    assert.equal(report.worstCaseErrorUnits, String(maxError));
  }
});
