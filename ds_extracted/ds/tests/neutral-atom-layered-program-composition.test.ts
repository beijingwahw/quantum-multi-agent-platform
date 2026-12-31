import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  composeNeutralAtomLayeredPrograms,
  type NeutralAtomLayeredProgramCompositionRequest,
} from '../src/research/neutral-atom-layered-program-composition.js';
import { verifyNeutralAtomLayeredProgramComposition } from '../src/research/neutral-atom-layered-program-composition-replay.js';
const r: NeutralAtomLayeredProgramCompositionRequest = {
  contextId: 'runtime',
  jobs: [
    {
      id: 'a',
      arrivalTick: 0,
      atomIds: ['a0', 'a1'],
      layers: [
        { id: 'a0', opcode: 'cz', groups: [['a0', 'a1']], transportReadyTick: 0 },
        { id: 'a1', opcode: 'cz', groups: [['a0', 'a1']], transportReadyTick: 5 },
      ],
    },
    {
      id: 'b',
      arrivalTick: 8,
      atomIds: ['b0', 'b1'],
      layers: [
        { id: 'b0', opcode: 'cz', groups: [['b0', 'b1']], transportReadyTick: 1 },
        { id: 'b1', opcode: 'cz', groups: [['b0', 'b1']], transportReadyTick: 12 },
      ],
    },
  ],
  composition: [
    { stageId: 'first', layers: [{ jobId: 'a', layerId: 'a0' }] },
    {
      stageId: 'both',
      layers: [
        { jobId: 'a', layerId: 'a1' },
        { jobId: 'b', layerId: 'b0' },
      ],
    },
    { stageId: 'last', layers: [{ jobId: 'b', layerId: 'b1' }] },
  ],
  maxWork: 1000,
};
test('original layered programs compose into complete native pulses with exact max readiness and independently verified order', () => {
  const e = composeNeutralAtomLayeredPrograms(r);
  assert.deepEqual(
    e.stageReadiness.map((x) => x.transportNotBeforeTick),
    [0, 8, 12],
  );
  assert.deepEqual(e.stages[1]?.groups, [
    ['a0', 'a1'],
    ['b0', 'b1'],
  ]);
  assert.equal(verifyNeutralAtomLayeredProgramComposition(r, e).valid, true);
  assert.equal(
    verifyNeutralAtomLayeredProgramComposition(r, {
      ...e,
      stageReadiness: e.stageReadiness.map((x) => ({ ...x, transportNotBeforeTick: 0 })),
    }).valid,
    false,
  );
  const wrong = { ...r, composition: [r.composition[1]!, r.composition[0]!, r.composition[2]!] };
  assert.throws(() => composeNeutralAtomLayeredPrograms(wrong), /order/);
  assert.equal(verifyNeutralAtomLayeredProgramComposition(wrong, e).valid, false);
});
