import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateQuantumRecordChain,
  evaluateQuantumRecordCuts,
} from '../src/research/quantum-record-leakage.js';
import type {
  RecordChannel,
  QuantumRecordModel,
  GaussianIntegerEntry,
} from '../src/research/quantum-record-leakage.js';
const real = (m: number[][]): ReadonlyArray<readonly GaussianIntegerEntry[]> =>
  m.map((row) => row.map((v) => [v, 0] as const));
const channel = (id: string, m: number[][], denominator = 1): RecordChannel => ({
  id,
  denominator,
  kraus: [{ id: 'u', branchId: 'all', matrix: real(m) }],
});
const H = channel(
    'H',
    [
      [1, 1],
      [1, -1],
    ],
    2,
  ),
  I = channel('I', [
    [1, 0],
    [0, 1],
  ]);
const record: QuantumRecordModel = {
  recordId: 'fixed-one',
  dimension: 2,
  recordBasis: [1],
  pureState: [
    [0, 0],
    [1, 0],
  ],
};
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
test('fixed readout leakage: Hadamard loses one half, dephasing leaves it unchanged, cut worst remains half', () => {
  const r = evaluateQuantumRecordChain(record, [H]);
  assert.deepEqual(r.finalDeficit, f('1', '2'));
  assert.equal(r.finalCertaintyTransferStatus, 'record-leaked');
  assert.equal(r.steps[0]?.worstCaseZero, false);
  assert.equal(r.steps[0]?.fixedPointZero, false);
  assert.deepEqual(r.steps[0]?.worstLeakageUpper, f('1', '2'));
  const dephase: RecordChannel = {
    id: 'dephase',
    denominator: 1,
    kraus: [
      {
        id: '0',
        branchId: 'zero',
        matrix: real([
          [1, 0],
          [0, 0],
        ]),
      },
      {
        id: '1',
        branchId: 'one',
        matrix: real([
          [0, 0],
          [0, 1],
        ]),
      },
    ],
  };
  const after = evaluateQuantumRecordChain(record, [H, dephase]);
  assert.deepEqual(after.finalDeficit, r.finalDeficit);
  assert.deepEqual(
    after.steps[1]?.branches.map((b) => [b.branchProbability, b.conditionalDeficit]),
    [
      [f('1', '2'), f('1', '1')],
      [f('1', '2'), f('0', '1')],
    ],
  );
  const cuts = evaluateQuantumRecordCuts(record, [I, H]);
  assert.equal(cuts.worstCutId, 'H');
  assert.deepEqual(cuts.worstDeficit, f('1', '2'));
  assert.equal(cuts.allCutsPreserveCertainRecord, false);
});
test('one-sided subspace preservation is strictly weaker than fixed projector for amplitude damping', () => {
  const damp: RecordChannel = {
    id: 'damp',
    denominator: 25,
    kraus: [
      {
        id: 'no',
        branchId: 'no',
        matrix: real([
          [5, 0],
          [0, 3],
        ]),
      },
      {
        id: 'jump',
        branchId: 'jump',
        matrix: real([
          [0, 4],
          [0, 0],
        ]),
      },
    ],
  };
  const r = evaluateQuantumRecordChain(
    {
      ...record,
      recordBasis: [0],
      pureState: [
        [1, 0],
        [0, 0],
      ],
    },
    [damp],
  );
  assert.equal(r.finalCertaintyTransferStatus, 'record-preserved');
  assert.equal(r.steps[0]?.worstCaseZero, true);
  assert.equal(r.steps[0]?.fixedPointZero, false);
  assert.equal(r.steps[0]?.branches[1]?.conditionalDeficit, null);
  const swap = channel('swap', [
    [1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ]);
  const s = evaluateQuantumRecordChain(
    {
      recordId: 'subspace',
      dimension: 3,
      recordBasis: [0, 1],
      pureState: [
        [1, 0],
        [0, 0],
        [0, 0],
      ],
    },
    [swap],
  );
  assert.equal(s.finalCertaintyTransferStatus, 'record-preserved');
  assert.equal(s.steps[0]?.worstCaseZero, false);
  assert.deepEqual(s.steps[0]?.worstLeakageLower, f('1', '1'));
});
test('signed decrements telescope under coherent recovery; initially uncertain record stays distinctly labeled', () => {
  const r = evaluateQuantumRecordChain(record, [H, { ...H, id: 'H-inverse' }]);
  assert.deepEqual(
    r.steps.map((s) => s.signedDecrement),
    [f('1', '2'), f('-1', '2')],
  );
  assert.deepEqual(r.signedTotalDecrement, f('0', '1'));
  assert.equal(r.finalCertaintyTransferStatus, 'record-preserved');
  assert.equal(r.allIntermediateTransfersPreserveCertainRecord, false);
  assert.equal(r.firstLeakyChannelId, 'H');
  const u = evaluateQuantumRecordChain(
    {
      ...record,
      pureState: [
        [1, 0],
        [1, 0],
      ],
    },
    [I],
  );
  assert.equal(u.finalCertaintyTransferStatus, 'initially-not-certain');
});
test('canonical Frauchiger–Renner amplitude model reproduces trigger 1/6 and terminal probability 1/12', () => {
  const state = {
    recordId: 'joint',
    dimension: 4,
    recordBasis: [3],
    pureState: [
      [1, 0],
      [0, 0],
      [1, 0],
      [1, 0],
    ] as const,
  };
  const h0 = channel(
      'H0',
      [
        [1, 0, 1, 0],
        [0, 1, 0, 1],
        [1, 0, -1, 0],
        [0, 1, 0, -1],
      ],
      2,
    ),
    h1 = channel(
      'H1',
      [
        [1, 1, 0, 0],
        [1, -1, 0, 0],
        [0, 0, 1, 1],
        [0, 0, 1, -1],
      ],
      2,
    );
  const terminal = evaluateQuantumRecordChain(state, [h0, h1]),
    trigger = evaluateQuantumRecordChain({ ...state, recordBasis: [2, 3] }, [h0]);
  assert.deepEqual(terminal.guaranteedPostRecordProbability, f('1', '12'));
  assert.deepEqual(trigger.guaranteedPostRecordProbability, f('1', '6'));
});
test('rejects malformed or nontrace-preserving declared channels and handles genuinely complex amplitudes', () => {
  assert.throws(
    () =>
      evaluateQuantumRecordChain(record, [
        channel('bad', [
          [1, 0],
          [0, 0],
        ]),
      ]),
    /trace-preserving/,
  );
  assert.throws(
    () => evaluateQuantumRecordChain({ ...record, recordBasis: [1, 1] }, [I]),
    /duplicate/,
  );
  const complex: RecordChannel = {
    id: 'phase',
    denominator: 1,
    kraus: [
      {
        id: 's',
        branchId: 'all',
        matrix: [
          [
            [1, 0],
            [0, 0],
          ],
          [
            [0, 0],
            [0, 1],
          ],
        ],
      },
    ],
  };
  const r = evaluateQuantumRecordChain(record, [complex]);
  assert.equal(r.steps[0]?.fixedPointZero, true);
  assert.equal(r.finalCertaintyTransferStatus, 'record-preserved');
});

test('FR refused transfer: complementary selective Lüders instrument has record-conditioned branch mass 1/2 and leakage 1/2', () => {
  const measureX: RecordChannel = {
    id: 'complementary',
    denominator: 4,
    kraus: [
      {
        id: 'plus',
        branchId: 'plus',
        matrix: real([
          [1, 1],
          [1, 1],
        ]),
      },
      {
        id: 'minus',
        branchId: 'minus',
        matrix: real([
          [1, -1],
          [-1, 1],
        ]),
      },
    ],
  };
  const m = {
    recordId: 'prediction-plus-in-record-basis',
    dimension: 2,
    recordBasis: [0],
    pureState: [
      [1, 0],
      [0, 0],
    ] as const,
  };
  const r = evaluateQuantumRecordChain(m, [measureX]);
  assert.deepEqual(r.finalDeficit, f('1', '2'));
  assert.equal(r.allIntermediateTransfersPreserveCertainRecord, false);
  for (const b of r.steps[0]!.branches) {
    assert.deepEqual(b.branchProbability, f('1', '2'));
    assert.deepEqual(b.conditionalDeficit, f('1', '2'));
    assert.deepEqual(b.weightedDeficit, f('1', '4'));
  }
});
