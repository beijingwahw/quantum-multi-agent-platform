import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyNeutralAtomAodStroke } from '../src/research/neutral-atom-aod-stroke.js';
import { verifyNeutralAtomAodStrokeEvidence } from '../src/research/neutral-atom-aod-stroke-replay.js';
import {
  optimizeNeutralAtomAodTransport,
  type NeutralAtomAodTransportRequest,
} from '../src/research/neutral-atom-aod-transport-dp.js';
import { verifyNeutralAtomAodTransport } from '../src/research/neutral-atom-aod-transport-dp-replay.js';
import { compileNeutralAtomFixedStages } from '../src/research/neutral-atom-fixed-stage-compiler.js';
import { verifyNeutralAtomFixedStageCompilation } from '../src/research/neutral-atom-fixed-stage-compiler-replay.js';
import {
  evaluateNeutralAtomWorldline,
  type NeutralAtomWorldlineRequest,
} from '../src/research/neutral-atom-worldline-ledger.js';
import { verifyNeutralAtomWorldlineLedger } from '../src/research/neutral-atom-worldline-ledger-replay.js';
const r: NeutralAtomAodTransportRequest = {
  contextId: 'crosspoint',
  coordinateUnit: 'grid',
  tickUnit: 'tick',
  minimumSeparation: 1,
  maximumSpeedUnitsPerTick: 10,
  strokeOverheadTicks: 0,
  maxWork: 10000,
  atoms: [
    { id: 'a', from: [0, 0], to: [2, 0] },
    { id: 'b', from: [4, 4], to: [6, 4] },
    { id: 'idle', from: [0, 4], to: [0, 4] },
  ],
};
test('occupied uncarried Cartesian crossing is geometrically safe but strict pickup closure requires separate strokes', () => {
  const stroke = {
    contextId: r.contextId,
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: r.minimumSeparation,
    maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
    startTick: 0,
    endTick: 1,
    atoms: r.atoms.map((a, i) => ({ ...a, carriedByAod: i < 2 })),
  };
  const legacy = verifyNeutralAtomAodStroke(stroke);
  assert.equal(legacy.geometry.geometryAdmitted, true);
  assert.equal(legacy.admitted, true);
  assert.equal(legacy.pickupIntersectionViolations, 1);
  const strict = { ...stroke, requirePickupIntersectionClosure: true },
    e = verifyNeutralAtomAodStroke(strict);
  assert.equal(e.admitted, false);
  assert.equal(e.pickupIntersectionClosureEnforced, true);
  assert.equal(verifyNeutralAtomAodStrokeEvidence(strict, e).valid, true);
  const q = { ...r, requirePickupIntersectionClosure: true },
    legacyPath = optimizeNeutralAtomAodTransport(r),
    strictPath = optimizeNeutralAtomAodTransport(q);
  assert.equal(legacyPath.minimumTicks, '1');
  assert.equal(strictPath.minimumTicks, '2');
  assert.equal(verifyNeutralAtomAodTransport(q, strictPath, 10000).valid, true);
  assert.equal(verifyNeutralAtomAodTransport(q, legacyPath, 10000).valid, false);
});
test('strict pickup closure is preserved through independent fixed-stage planning and native worldline digest', () => {
  const model: Omit<NeutralAtomWorldlineRequest, 'steps'> = {
    contextId: r.contextId,
    programId: 'storage',
    modelId: 'closure',
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: 1,
    maximumSpeedUnitsPerTick: 10,
    requirePickupIntersectionClosure: true,
    entanglingZoneMinimumX: 10,
    interactionRadius: 2,
    czPulseTicks: 1,
    cczPulseTicks: 2,
    transferOverheadTicksPerStroke: 0,
    initial: r.atoms.map((a) => ({ id: a.id, position: a.from })),
    final: r.atoms.map((a) => ({ id: a.id, position: a.to })),
    stages: [],
    costScale: 1000,
    transferLogLossUnits: 1,
    atomTickLogLossUnits: 1,
    czLogLossUnits: 1,
    cczLogLossUnits: 1,
    maxWork: 10000,
  };
  const q = { model, placements: [], maxSearchWork: 10000, includeSegmentEvidence: true };
  const compiled = compileNeutralAtomFixedStages(q);
  assert.equal(compiled.minimumTicks, '2');
  const replay = verifyNeutralAtomFixedStageCompilation(q, compiled, 10000);
  assert.equal(replay.valid, true, replay.error ?? 'failed');
  const legacy = {
    ...model,
    requirePickupIntersectionClosure: false,
    steps: [
      {
        kind: 'stroke' as const,
        startTick: 0,
        endTick: 1,
        moves: [
          { id: 'a', to: [2, 0] as const },
          { id: 'b', to: [6, 4] as const },
        ],
      },
    ],
  };
  const e = evaluateNeutralAtomWorldline(legacy);
  assert.throws(
    () => evaluateNeutralAtomWorldline({ ...legacy, requirePickupIntersectionClosure: true }),
    /Inadmissible/,
  );
  assert.match(
    verifyNeutralAtomWorldlineLedger({ ...legacy, requirePickupIntersectionClosure: true }, e)
      .error ?? '',
    /intersection/,
  );
});
