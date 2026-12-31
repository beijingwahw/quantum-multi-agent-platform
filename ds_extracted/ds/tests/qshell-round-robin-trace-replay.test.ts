import test from 'node:test';
import assert from 'node:assert/strict';
import {
  replayQShellRoundRobinTrace as replay,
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
import { verifyQShellRoundRobinTrace } from '../src/research/qshell-round-robin-trace-replay.js';
test('independent remaining-population dispatch verifies fallback timeline and rejects tampered start', () => {
  const p = replay(base);
  assert.equal(
    verifyQShellRoundRobinTrace(base, p, 1000).status,
    'independently-verified-qshell-round-robin-trace',
  );
  assert.equal(
    verifyQShellRoundRobinTrace(base, p, 1).status,
    'independent-qshell-trace-replay-work-withheld',
  );
  if (p.status !== 'trace-verified') return;
  const v = {
    ...p,
    records: p.records.map((row, i) => (i === 0 ? { ...row, startTick: row.startTick + 1 } : row)),
  };
  assert.equal(verifyQShellRoundRobinTrace(base, v, 1000).status, 'proof-mismatch');
  const bad = { ...base, records: [record('a', 0, 0), record('a', 2, 1)] };
  assert.equal(verifyQShellRoundRobinTrace(bad, replay(bad), 1000).status, 'producer-withheld');
});
