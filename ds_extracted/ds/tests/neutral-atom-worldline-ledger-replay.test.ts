import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateNeutralAtomWorldline,
  type NeutralAtomWorldlineRequest,
} from '../src/research/neutral-atom-worldline-ledger.js';
import { verifyNeutralAtomWorldlineLedger } from '../src/research/neutral-atom-worldline-ledger-replay.js';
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
test('independent worldline geometric and cost replay sees interior collision, missing pulse, forged loss and trace', () => {
  const e = evaluateNeutralAtomWorldline(r);
  assert.equal(verifyNeutralAtomWorldlineLedger(r, e).valid, true);
  assert.equal(verifyNeutralAtomWorldlineLedger(r, { ...e, totalLogLossUnits: '0' }).valid, false);
  const forged = structuredClone(e);
  forged.trace[0] = { kind: 'stroke', proofDigest: '0'.repeat(64) };
  assert.equal(verifyNeutralAtomWorldlineLedger(r, forged).valid, false);
  const obstructed: NeutralAtomWorldlineRequest = {
    ...r,
    initial: [...r.initial.slice(0, 2), { id: 'idle', position: [2, 0] }],
    final: [...r.final.slice(0, 2), { id: 'idle', position: [2, 0] }],
  };
  assert.throws(() => evaluateNeutralAtomWorldline(obstructed), /Inadmissible/);
  assert.match(
    verifyNeutralAtomWorldlineLedger(obstructed, e).error ?? '',
    /Continuous worldline clearance/,
  );
  assert.equal(
    verifyNeutralAtomWorldlineLedger({ ...r, steps: r.steps.slice(0, 2) }, e).valid,
    false,
  );
});
