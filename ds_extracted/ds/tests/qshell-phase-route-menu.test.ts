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
import { optimizeQShellPhaseRouteMenu } from '../src/research/qshell-phase-route-menu.js';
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
test('phase setup constraints select globally best matched menu rather than independently cheapest route', () => {
  const m = {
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
  };
  const p = optimizeQShellPhaseRouteMenu(m);
  assert.equal(p.status, 'optimal-qshell-phase-route-menu');
  assert.deepEqual(p.best?.candidateIndices, [2, 1]);
  assert.equal(p.best?.minimumSlackTicks, '8');
  assert.equal(p.best?.totalSetupTicks, '1');
  assert.equal(
    optimizeQShellPhaseRouteMenu({ ...m, maximumReplayTransitions: 1 }).status,
    'qshell-phase-route-work-withheld',
  );
  assert.deepEqual(
    optimizeQShellPhaseRouteMenu({ ...m, maximumTotalSetupTicks: 0 }).best?.candidateIndices,
    [0, 0],
  );
});
