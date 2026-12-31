import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NeutralAtomWorldlineRequest } from '../src/research/neutral-atom-worldline-ledger.js';
import { compileNeutralAtomFixedStages } from '../src/research/neutral-atom-fixed-stage-compiler.js';
import { verifyNeutralAtomFixedStageCompilation } from '../src/research/neutral-atom-fixed-stage-compiler-replay.js';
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

test('actual opt-in fixed-stage segment evidence independently binds optimum and whole native worldline', () => {
  const { steps: _steps, ...model } = r;
  const q = {
    model,
    maxSearchWork: 10000,
    includeSegmentEvidence: true,
    placements: [
      {
        stageId: 's0',
        atoms: [
          { id: 'a', position: [5, 0] as const },
          { id: 'b', position: [5, 2] as const },
          { id: 'idle', position: [0, 8] as const },
        ],
      },
    ],
  };
  const e = compileNeutralAtomFixedStages(q);
  assert.equal(e.minimumTicks, '3');
  const v = verifyNeutralAtomFixedStageCompilation(q, e, 10000);
  assert.equal(v.valid, true, v.error ?? 'replay failed');
  assert.equal(
    verifyNeutralAtomFixedStageCompilation(q, e, 1).status,
    'independent-work-exhausted',
  );
  assert.equal(
    verifyNeutralAtomFixedStageCompilation(
      { ...q, includeSegmentEvidence: false },
      compileNeutralAtomFixedStages({ ...q, includeSegmentEvidence: false }),
      10000,
    ).status,
    'producer-evidence-withheld',
  );
  assert.ok(e.segmentEvidence);
  const corrupted = structuredClone(e);
  corrupted.segmentEvidence![0]!.states++;
  assert.equal(verifyNeutralAtomFixedStageCompilation(q, corrupted, 10000).valid, false);
  assert.equal(
    verifyNeutralAtomFixedStageCompilation(q, { ...e, minimumTicks: '0' }, 10000).valid,
    false,
  );
});
