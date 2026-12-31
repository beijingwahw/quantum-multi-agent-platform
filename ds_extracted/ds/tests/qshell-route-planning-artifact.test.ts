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
import { compileQShellRoutePlanningArtifact } from '../src/core/qpu/qshell-route-planning-artifact.js';
import { verifyQShellRoutePlanningArtifact } from '../src/core/qpu/qshell-route-planning-artifact-replay.js';
test('only independently verified total route search yields an admitted loaded-service reservation payload', () => {
  const r = { routeOptimization: base, maximumReplayLeaves: 4 };
  const p = compileQShellRoutePlanningArtifact(r);
  assert.equal(p.status, 'verified-qshell-route-planning-artifact');
  assert.equal(
    verifyQShellRoutePlanningArtifact(r, p).status,
    'verified-qshell-route-planning-artifact-replay',
  );
  assert.equal(
    compileQShellRoutePlanningArtifact({ ...r, maximumReplayLeaves: 3 }).status,
    'qshell-route-planning-artifact-withheld',
  );
  if (!p.artifact) return;
  const a = p.artifact;
  const changed = {
    ...p,
    artifact: {
      ...a,
      reservation: {
        ...a.reservation,
        contexts: a.reservation.contexts.map((c) => ({ ...c, route: route('A') })),
      },
    },
  };
  assert.equal(verifyQShellRoutePlanningArtifact(r, changed).status, 'proof-mismatch');
});
