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
import { compileQShellPhaseTracePlanningArtifact } from '../src/core/qpu/qshell-phase-trace-planning-artifact.js';
import { verifyQShellPhaseTracePlanningArtifact } from '../src/core/qpu/qshell-phase-trace-planning-artifact-replay.js';
test('serial phase trace artifact charges interphase setup and independently verifies absolute time cap', () => {
  const r = {
    routes: {
      menu: {
        phases: [
          { id: 'p0', variants: [base.reservation] },
          { id: 'p1', variants: [base.reservation] },
        ],
        transitionTicks: [[[3]]],
        maximumTotalSetupTicks: 3,
        maximumReplayTransitions: 100,
      },
      maximumCompletePaths: 1,
    },
    phases: [
      { id: 'p0', records: base.records, minimumDurationTicks: 20 },
      { id: 'p1', records: base.records, minimumDurationTicks: 16 },
    ],
    maximumTraceWorkPerPhase: 1000,
    maximumTraceReplayWorkPerPhase: 1000,
    maximumOverallTicks: 39,
  };
  const p = compileQShellPhaseTracePlanningArtifact(r);
  assert.equal(p.status, 'verified-qshell-phase-trace-planning-artifact');
  assert.equal(
    verifyQShellPhaseTracePlanningArtifact(r, p).status,
    'verified-qshell-phase-trace-planning-artifact-replay',
  );
  assert.equal(p.artifact?.totalElapsedTicks, '39');
  assert.equal(
    compileQShellPhaseTracePlanningArtifact({ ...r, maximumOverallTicks: 38 }).status,
    'qshell-phase-trace-plan-withheld',
  );
  if (!p.artifact) return;
  const a = p.artifact;
  assert.equal(
    verifyQShellPhaseTracePlanningArtifact(r, { ...p, artifact: { ...a, totalElapsedTicks: '38' } })
      .status,
    'proof-mismatch',
  );
});
