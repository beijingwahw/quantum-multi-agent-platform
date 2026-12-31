import test from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeQShellRoutes as optimize,
  type QShellRouteOptimizationRequest,
} from '../src/research/qshell-route-optimization.js';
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
import { verifyQShellRouteOptimization } from '../src/research/qshell-route-optimization-replay.js';

test('independent exact mixed-radix route replay verifies lexicographic winner and rejects altered claims', () => {
  const result = optimize(base);
  assert.equal(
    verifyQShellRouteOptimization(base, result, 4).status,
    'verified-optimal-qshell-route',
  );
  assert.equal(
    verifyQShellRouteOptimization(base, result, 3).status,
    'independent-qshell-route-replay-work-withheld',
  );
  if (result.status !== 'optimal' || !result.best) return;
  assert.equal(
    verifyQShellRouteOptimization(
      base,
      { ...result, best: { ...result.best, candidateIndices: [1, 0] } },
      4,
    ).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyQShellRouteOptimization(
      base,
      { ...result, best: { ...result.best, minimumSlackTicks: '999' } },
      4,
    ).status,
    'proof-mismatch',
  );
  const dead = {
    ...base,
    contexts: base.contexts.map((x) => ({
      ...x,
      context: { ...x.context, decodingDeadlineTicks: 1 },
    })),
  };
  assert.equal(
    verifyQShellRouteOptimization(dead, optimize(dead), 4).status,
    'verified-mandatory-context-infeasible',
  );
});
