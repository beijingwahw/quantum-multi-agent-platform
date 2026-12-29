import { optimizeNeutralAtomPlacementBank } from '../src/research/neutral-atom-placement-bank.js';
import { compileNeutralAtomFixedStages } from '../src/research/neutral-atom-fixed-stage-compiler.js';
import { compareNeutralAtomWorldlines } from '../src/research/neutral-atom-worldline-comparison.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateNeutralAtomWorldline as evalWorld,
  type NeutralAtomWorldlineRequest,
} from '../src/research/neutral-atom-worldline-ledger.js';
const r: NeutralAtomWorldlineRequest = {
  contextId: 'world',
  programId: 'cz',
  modelId: 'declared',
  coordinateUnit: 'grid',
  tickUnit: 'tick',
  minimumSeparation: 1,
  maximumSpeedUnitsPerTick: 10,
  entanglingZoneMinimumX: 5,
  interactionRadius: 2,
  czPulseTicks: 1,
  cczPulseTicks: 2,
  transferOverheadTicksPerStroke: 0,
  initial: [
    { id: 'a', position: [0, 0] },
    { id: 'b', position: [0, 2] },
    { id: 'idle', position: [0, 8] },
  ],
  final: [
    { id: 'a', position: [0, 0] },
    { id: 'b', position: [0, 2] },
    { id: 'idle', position: [0, 8] },
  ],
  stages: [{ id: 's0', opcode: 'cz', groups: [['a', 'b']] }],
  steps: [
    {
      kind: 'stroke',
      startTick: 0,
      endTick: 1,
      moves: [
        { id: 'a', to: [5, 0] },
        { id: 'b', to: [5, 2] },
      ],
    },
    { kind: 'pulse', startTick: 1, endTick: 2, stageId: 's0' },
    {
      kind: 'stroke',
      startTick: 2,
      endTick: 3,
      moves: [
        { id: 'a', to: [0, 0] },
        { id: 'b', to: [0, 2] },
      ],
    },
  ],
  costScale: 1000,
  transferLogLossUnits: 3,
  atomTickLogLossUnits: 2,
  czLogLossUnits: 7,
  cczLogLossUnits: 10,
  maxWork: 10000,
};
test('complete worldline cost charges idle atoms on every tick, all pickups/drops and native gates', () => {
  const a = evalWorld(r);
  assert.equal(a.transfers, 8);
  assert.equal(a.dephasingLogLossUnits, '18');
  assert.equal(a.gateLogLossUnits, '7');
  assert.equal(a.totalLogLossUnits, '49');
  assert.equal(a.hardwareFidelityProved, false);
});
test('incomplete traces, causal pulse order and unintended atoms are rejected', () => {
  assert.throws(() => evalWorld({ ...r, steps: r.steps.slice(0, 2) }), /Incomplete/);
  assert.throws(
    () =>
      evalWorld({
        ...r,
        steps: [
          r.steps[0]!,
          { kind: 'pulse', startTick: 1, endTick: 2, stageId: 'wrong' },
          r.steps[2]!,
        ],
      }),
    /sequence/,
  );
  assert.throws(
    () =>
      evalWorld({
        ...r,
        steps: [
          {
            kind: 'stroke',
            startTick: 0,
            endTick: 1,
            moves: [
              { id: 'a', to: [5, 0] },
              { id: 'b', to: [5, 2] },
              { id: 'idle', to: [5, 8] },
            ],
          },
          ...r.steps.slice(1),
        ],
      }),
    /extraneous/,
  );
});

test('same-program transport-count and register-time tradeoff has an exact shared calibration box', () => {
  const baseline = {
    ...r,
    steps: [
      { ...r.steps[0]!, startTick: 0, endTick: 4 },
      { ...r.steps[1]!, startTick: 4, endTick: 5 },
      { ...r.steps[2]!, startTick: 5, endTick: 10 },
    ],
  };
  const candidate: NeutralAtomWorldlineRequest = {
    ...r,
    steps: [
      {
        kind: 'stroke',
        startTick: 0,
        endTick: 1,
        moves: [
          { id: 'a', to: [3, 0] },
          { id: 'b', to: [3, 2] },
        ],
      },
      {
        kind: 'stroke',
        startTick: 1,
        endTick: 2,
        moves: [
          { id: 'a', to: [5, 0] },
          { id: 'b', to: [5, 2] },
        ],
      },
      { kind: 'pulse', startTick: 2, endTick: 3, stageId: 's0' },
      {
        kind: 'stroke',
        startTick: 3,
        endTick: 4,
        moves: [
          { id: 'a', to: [0, 0] },
          { id: 'b', to: [0, 2] },
        ],
      },
    ],
  };
  const q = {
    baseline,
    candidate,
    transferLossRange: [2, 4] as const,
    atomTickLossRange: [1, 3] as const,
  };
  const a = compareNeutralAtomWorldlines(q);
  assert.equal(a.savedTransfers, '-4');
  assert.equal(a.savedAtomTicks, '18');
  assert.equal(a.exactLogFidelityGainUnits, '24');
  assert.equal(a.calibrationGainLowerUnits, '2');
  assert.equal(a.calibrationGainUpperUnits, '46');
  assert.equal(a.decision, 'candidate-robustly-better');
  assert.equal(
    compareNeutralAtomWorldlines({ ...q, transferLossRange: [2, 10] }).decision,
    'ordering-not-robustly-resolved',
  );
  assert.throws(
    () =>
      compareNeutralAtomWorldlines({ ...q, candidate: { ...candidate, programId: 'different' } }),
    /matched/,
  );
});

test('pulse duration and transfer overhead are physical model admission constraints', () => {
  assert.throws(() => evalWorld({ ...r, czPulseTicks: 2 }), /pulse duration/);
  assert.throws(() => evalWorld({ ...r, transferOverheadTicksPerStroke: 1 }), /movement interval/);
});

test('fixed native pulse placements compile into a complete exact transport optimum', () => {
  const { steps: _steps, ...model } = r;
  const a = compileNeutralAtomFixedStages({
    model,
    maxSearchWork: 10000,
    placements: [
      {
        stageId: 's0',
        atoms: [
          { id: 'a', position: [5, 0] },
          { id: 'b', position: [5, 2] },
          { id: 'idle', position: [0, 8] },
        ],
      },
    ],
  });
  assert.equal(a.status, 'minimum-ticks-proved-for-fixed-placements');
  assert.equal(a.minimumTicks, '3');
  assert.equal(a.proof?.totalLogLossUnits, '49');
  assert.equal(a.proof?.completedStages, 1);
  const b = compileNeutralAtomFixedStages({
    model: { ...model, transferOverheadTicksPerStroke: 1 },
    maxSearchWork: 10000,
    placements: [
      {
        stageId: 's0',
        atoms: [
          { id: 'a', position: [5, 0] },
          { id: 'b', position: [5, 2] },
          { id: 'idle', position: [0, 8] },
        ],
      },
    ],
  });
  assert.equal(b.minimumTicks, '5');
  assert.equal(b.proof?.totalLogLossUnits, '61');
  assert.throws(
    () =>
      compileNeutralAtomFixedStages({
        model,
        maxSearchWork: 10000,
        placements: [{ stageId: 'other', atoms: r.initial }],
      }),
    /identity/,
  );
});

test('frozen placement bank ranks only complete exact worldlines at matched cost', () => {
  const { steps: _steps, ...model } = r;
  const placements = (x: number) => [
    {
      stageId: 's0',
      atoms: [
        { id: 'a', position: [x, 0] as const },
        { id: 'b', position: [x, 2] as const },
        { id: 'idle', position: [0, 8] as const },
      ],
    },
  ];
  const q = {
    bankId: 'frozen',
    model,
    maxSearchWork: 100000,
    maxReplayBudget: 30000,
    candidates: [
      { id: 'far', placements: placements(15) },
      { id: 'near', placements: placements(5) },
      { id: 'tie', placements: placements(6) },
    ],
  };
  const a = optimizeNeutralAtomPlacementBank(q);
  assert.equal(a.evaluated, 3);
  assert.equal(a.bestId, 'near');
  assert.deepEqual(a.ties, ['near', 'tie']);
  assert.equal(a.minimumCostUnits, '49');
  assert.equal(a.selectedProof?.completedStages, 1);
  assert.throws(
    () => optimizeNeutralAtomPlacementBank({ ...q, maxReplayBudget: 29999 }),
    /budget|admission/,
  );
  assert.throws(
    () =>
      optimizeNeutralAtomPlacementBank({ ...q, candidates: [q.candidates[0]!, q.candidates[0]!] }),
    /duplicate/,
  );
});
