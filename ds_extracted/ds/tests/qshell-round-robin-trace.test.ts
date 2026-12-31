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
test('finite service timeline respects cyclic reservations and charges fallback elapsed activation', () => {
  const result = replay(base);
  assert.equal(result.status, 'trace-verified');
  assert.deepEqual(
    result.records?.map((x) => [x.id, x.serviceId, x.startTick, x.correctionReadyTick]),
    [
      ['a0', 'A', 1, 4],
      ['b0', 'A', 3, 6],
      ['a1', 'B', 11, 14],
      ['b1', 'B', 13, 16],
    ],
  );
  assert.deepEqual(result.violations, []);
});
test('a compatible reservation is not an observed trace proof when actual arrivals violate obligations', () => {
  const result = replay({ ...base, records: [record('a', 0, 0), record('a', 2, 1)] });
  assert.equal(result.status, 'trace-violated');
  assert.deepEqual(result.violations?.map((x) => x.reason).sort(), [
    'minimum-service-arrival-gap',
    'multiple-outstanding-records',
    'sequence-gap-or-reorder',
  ]);
  assert.throws(
    () => replay({ ...base, records: [{ ...record('a', 0, 0), serviceImageDigest: 'stale' }] }),
    /image identity/,
  );
  assert.throws(
    () => replay({ ...base, records: [{ ...record('a', 0, 0, 'fallback'), activationTicks: 3 }] }),
    /fallback activation/,
  );
  assert.equal(replay({ ...base, maxWork: 1 }).status, 'work-budget-exhausted');
});
test('32 finite replay schedules match independent tick-by-tick cyclic service simulation', () => {
  let seed = 394;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const records = ['a', 'b'].flatMap((c) => {
      const offset = random(5);
      return Array.from({ length: 4 }, (_, i) => record(c, i, offset + i * 8));
    });
    const result = replay({ ...base, records });
    assert.equal(result.status, 'trace-verified');
    let cursor = 0,
      free = 0,
      done = 0;
    const starts = new Map<string, number>();
    for (let tick = 0; tick < 60 && done < records.length; tick++)
      if (tick >= free) {
        for (let j = 0; j < 2; j++) {
          const i = (cursor + j) % 2,
            c = ['a', 'b'][i]!,
            ready = records.find(
              (x) => x.contextId === c && x.releaseTick + 1 <= tick && !starts.has(x.id),
            );
          if (ready) {
            starts.set(ready.id, tick);
            cursor = (i + 1) % 2;
            free = tick + 2;
            done++;
            break;
          }
        }
      }
    assert.equal(done, records.length);
    for (const x of result.records) assert.equal(x.startTick, starts.get(x.id));
  }
});
