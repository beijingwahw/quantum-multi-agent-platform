import test from 'node:test';
import assert from 'node:assert/strict';
import { type QShellRouteOptimizationRequest } from '../src/research/qshell-route-optimization.js';
import {
  type QShellServiceContract,
  type QShellContext,
} from '../src/research/qshell-reservation-admission.js';
const service = (id: string, time = 3): QShellServiceContract => ({
  id,
  imageDigest: 'image-' + id,
  deviceId: 'fpga',
  target: 'V80',
  slotId: id,
  family: 'matching',
  code: 'surface',
  distance: 3,
  syndromeSchema: 's',
  correctionSchema: 'c',
  reachableEndpoints: ['q', 'ctrl'],
  maxPayloadBits: 32,
  maxContexts: 4,
  maxQueueRecords: 4,
  contextIsolation: 'private',
  readyTick: 0,
  serviceTicks: time,
  resources: { lut: 10, bram: 1, dsp: 0, cpu: 0 },
});
const c = (id: string, deadline = 12): Omit<QShellContext, 'route'> => ({
  id,
  code: 'surface',
  distance: 3,
  allowedFamilies: ['matching'],
  syndromeSchema: 's',
  correctionSchema: 'c',
  sourceEndpoint: 'q',
  correctionEndpoint: 'ctrl',
  payloadBits: 16,
  firstRecordTick: 0,
  minServiceArrivalGapTicks: 16,
  decodingDeadlineTicks: deadline,
});
const route = (primaryServiceId: string) => ({
  primaryServiceId,
  routeInTicks: 1,
  routeOutTicks: 0,
});
const base: QShellRouteOptimizationRequest = {
  contextId: 'shell',
  tickUnit: 'ticks',
  schedulingModel: 'serial-round-robin-one-outstanding-record',
  devices: [{ id: 'fpga', target: 'V80', available: { lut: 100, bram: 10, dsp: 0, cpu: 0 } }],
  services: [service('A'), service('B')],
  maxEvaluations: 1000,
  contexts: [
    { context: c('a'), candidates: [route('A'), route('B')] },
    { context: c('b'), candidates: [route('A'), route('B')] },
  ],
};
const { contexts, maxEvaluations: _, ...template } = base;
const variants = [
  { ...template, contexts: contexts.map((x) => ({ ...x.context, route: route('A') })) },
  {
    ...template,
    contexts: contexts.map((x, i) => ({ ...x.context, route: route(i === 0 ? 'A' : 'B') })),
  },
  {
    ...template,
    contexts: contexts.map((x, i) => ({ ...x.context, route: route(i === 0 ? 'B' : 'A') })),
  },
];
import { compileQShellPhaseRoutePlanningArtifact } from '../src/core/qpu/qshell-phase-route-planning-artifact.js';
import { verifyQShellPhaseRoutePlanningArtifact } from '../src/core/qpu/qshell-phase-route-planning-artifact-replay.js';
test('verified phase plan materializes exact chosen reservations with explicit interphase setup ledger', () => {
  const r = {
    menu: {
      phases: [
        { id: 'p0', variants },
        { id: 'p1', variants },
      ],
      transitionTicks: [
        [
          [0, 5, 5],
          [5, null, 2],
          [5, 1, null],
        ],
      ],
      maximumTotalSetupTicks: 1,
      maximumReplayTransitions: 100,
    },
    maximumCompletePaths: 9,
  };
  const p = compileQShellPhaseRoutePlanningArtifact(r);
  assert.equal(p.status, 'verified-qshell-phase-route-planning-artifact');
  assert.equal(
    verifyQShellPhaseRoutePlanningArtifact(r, p).status,
    'verified-qshell-phase-route-planning-artifact-replay',
  );
  assert.equal(
    compileQShellPhaseRoutePlanningArtifact({ ...r, maximumCompletePaths: 8 }).status,
    'qshell-phase-route-plan-withheld',
  );
  if (!p.artifact) return;
  assert.deepEqual(
    p.artifact.phases.map((x) => x.setupFromPreviousTicks),
    [0, 1],
  );
  const a = p.artifact;
  assert.equal(
    verifyQShellPhaseRoutePlanningArtifact(r, {
      ...p,
      artifact: { ...a, phases: a.phases.map((x) => ({ ...x, setupFromPreviousTicks: 0 })) },
    }).status,
    'proof-mismatch',
  );
});
