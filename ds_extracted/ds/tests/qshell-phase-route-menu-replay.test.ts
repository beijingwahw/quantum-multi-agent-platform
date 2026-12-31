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
import { verifyQShellPhaseRouteMenu } from '../src/research/qshell-phase-route-menu-replay.js';
test('independent complete phase route census verifies threshold DP and rejects changed setup or choice', () => {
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
  assert.equal(
    verifyQShellPhaseRouteMenu(m, p, 9).status,
    'verified-optimal-qshell-phase-route-menu',
  );
  assert.equal(
    verifyQShellPhaseRouteMenu(m, p, 8).status,
    'independent-qshell-phase-route-replay-work-withheld',
  );
  if (p.status !== 'optimal-qshell-phase-route-menu') return;
  assert.equal(
    verifyQShellPhaseRouteMenu(m, { ...p, best: { ...p.best, totalSetupTicks: '0' } }, 9).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyQShellPhaseRouteMenu(m, { ...p, best: { ...p.best, candidateIndices: [1, 2] } }, 9)
      .status,
    'proof-mismatch',
  );
});
test('32 seeded three-phase path cases match independent population under varying transition and total setup limits', () => {
  let seed = 930;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 32; i++) {
    const m = {
      phases: Array.from({ length: 3 }, (_, p) => ({ id: String(p), variants })),
      transitionTicks: Array.from({ length: 2 }, () =>
        Array.from({ length: 3 }, () =>
          Array.from({ length: 3 }, () => (draw(4) === 0 ? null : draw(5))),
        ),
      ),
      maximumTotalSetupTicks: draw(8),
      maximumReplayTransitions: 1000,
    };
    const p = optimizeQShellPhaseRouteMenu(m),
      v = verifyQShellPhaseRouteMenu(m, p, 27);
    assert.equal(
      v.status,
      p.status === 'optimal-qshell-phase-route-menu'
        ? 'verified-optimal-qshell-phase-route-menu'
        : 'verified-infeasible-qshell-phase-route-menu',
    );
  }
});
