import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type QShellRoundRobinTraceRequest,
  type QShellTraceRecord,
} from '../src/research/qshell-round-robin-trace.js';
import type {
  QShellServiceContract,
  QShellContext,
} from '../src/research/qshell-reservation-admission.js';
const service = (id: string): QShellServiceContract => ({
  id,
  imageDigest: 'image-' + id,
  deviceId: 'device',
  target: 'fpga',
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
  serviceTicks: 2,
  resources: { lut: 10, bram: 1, dsp: 0, cpu: 0 },
});
const context = (id: string): QShellContext => ({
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
  minServiceArrivalGapTicks: 8,
  decodingDeadlineTicks: 12,
  route: {
    primaryServiceId: 'A',
    routeInTicks: 1,
    routeOutTicks: 1,
    fallback: { serviceId: 'B', activationCutoffTicks: 2, routeInTicks: 1, routeOutTicks: 1 },
  },
});
const record = (
  contextId: string,
  sequence: number,
  releaseTick: number,
  route: 'primary' | 'fallback' = 'primary',
): QShellTraceRecord => ({
  id: contextId + sequence,
  contextId,
  sequence,
  releaseTick,
  route,
  activationTicks: route === 'primary' ? 0 : 2,
  syndromeSchema: 's',
  payloadBits: 16,
  serviceImageDigest: 'image-' + (route === 'primary' ? 'A' : 'B'),
});
const base: QShellRoundRobinTraceRequest = {
  reservation: {
    contextId: 'shell',
    tickUnit: 'declared-tick',
    schedulingModel: 'serial-round-robin-one-outstanding-record',
    devices: [{ id: 'device', target: 'fpga', available: { lut: 100, bram: 10, dsp: 0, cpu: 0 } }],
    services: [service('A'), service('B')],
    contexts: [context('a'), context('b')],
  },
  maxWork: 1000,
  records: [
    record('a', 0, 0),
    record('b', 0, 0),
    record('a', 1, 8, 'fallback'),
    record('b', 1, 8, 'fallback'),
  ],
};
import { compileQShellTracePlanningArtifact } from '../src/core/qpu/qshell-trace-planning-artifact.js';
import { verifyQShellTracePlanningArtifact } from '../src/core/qpu/qshell-trace-planning-artifact-replay.js';
test('independently verified finite trace binds mandatory chosen primary and fallback reservations', () => {
  const { contexts, ...template } = base.reservation;
  const r = {
    routes: {
      routeOptimization: {
        ...template,
        contexts: contexts.map(({ route, ...context }) => ({ context, candidates: [route] })),
        maxEvaluations: 100,
      },
      maximumReplayLeaves: 1,
    },
    records: base.records,
    maximumTraceWork: 1000,
    maximumTraceReplayWork: 1000,
  };
  const p = compileQShellTracePlanningArtifact(r);
  assert.equal(p.status, 'verified-qshell-trace-planning-artifact');
  assert.equal(
    verifyQShellTracePlanningArtifact(r, p).status,
    'verified-qshell-trace-planning-artifact-replay',
  );
  assert.equal(
    compileQShellTracePlanningArtifact({ ...r, maximumTraceReplayWork: 1 }).status,
    'qshell-trace-planning-withheld',
  );
  if (!p.artifact) return;
  const a = p.artifact;
  assert.equal(
    verifyQShellTracePlanningArtifact(r, { ...p, artifact: { ...a, records: a.records.slice(1) } })
      .status,
    'proof-mismatch',
  );
});
