import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateQShellReservations,
  type QShellReservationRequest,
  type QShellContext,
  type QShellServiceContract,
} from '../src/research/qshell-reservation-admission.js';
const svc = (id: string, serviceTicks = 3): QShellServiceContract => ({
  id,
  imageDigest: 'image-' + id,
  deviceId: 'fpga',
  target: 'V80',
  slotId: id,
  family: 'matching',
  code: 'surface',
  distance: 3,
  syndromeSchema: 's1',
  correctionSchema: 'c1',
  reachableEndpoints: ['q', 'c'],
  maxPayloadBits: 32,
  maxContexts: 4,
  maxQueueRecords: 4,
  contextIsolation: 'private',
  readyTick: 0,
  serviceTicks,
  resources: { lut: 40, bram: 2, dsp: 0, cpu: 0 },
});
const context = (
  id: string,
  primaryServiceId: string,
  decodingDeadlineTicks = 10,
): QShellContext => ({
  id,
  code: 'surface',
  distance: 3,
  allowedFamilies: ['matching'],
  syndromeSchema: 's1',
  correctionSchema: 'c1',
  sourceEndpoint: 'q',
  correctionEndpoint: 'c',
  payloadBits: 16,
  firstRecordTick: 0,
  minServiceArrivalGapTicks: 12,
  decodingDeadlineTicks,
  route: { primaryServiceId, routeInTicks: 1, routeOutTicks: 0 },
});
const base: QShellReservationRequest = {
  contextId: 'shell',
  tickUnit: 'ns-equivalent synthetic ticks',
  schedulingModel: 'serial-round-robin-one-outstanding-record',
  devices: [{ id: 'fpga', target: 'V80', available: { lut: 100, bram: 10, dsp: 0, cpu: 1 } }],
  services: [svc('A'), svc('B')],
  contexts: [context('existing', 'A', 7)],
};
test('a new context is refused when sharing breaks an incumbent strict deadline', () => {
  assert.equal(evaluateQShellReservations(base).admitted, true);
  const r = evaluateQShellReservations({
    ...base,
    contexts: [...base.contexts, context('new', 'A')],
  });
  assert.equal(r.admitted, false);
  assert.deepEqual(r.contexts[0]?.primary.reasons, ['deadline']);
  assert.equal(r.contexts[0]?.primary.latencyTicks, '7');
  assert.equal(r.contexts[1]?.admitted, true);
  const separate = evaluateQShellReservations({
    ...base,
    contexts: [...base.contexts, context('new', 'B')],
  });
  assert.equal(separate.admitted, true);
});
test('inactive fallback reserves real queue/throughput budget and elapsed cutoff must be charged', () => {
  const existing = context('existing', 'B', 7);
  const next = {
    ...context('new', 'A', 13),
    route: {
      primaryServiceId: 'A',
      routeInTicks: 1,
      routeOutTicks: 0,
      fallback: { serviceId: 'B', activationCutoffTicks: 6, routeInTicks: 1, routeOutTicks: 0 },
    },
  };
  const r = evaluateQShellReservations({ ...base, contexts: [existing, next] });
  assert.equal(r.admitted, false);
  assert.equal(r.contexts[0]?.primary.latencyTicks, '7');
  assert.deepEqual(r.contexts[1]?.fallback?.reasons, ['deadline']);
  assert.equal(r.contexts[1]?.fallback?.latencyTicks, '13');
});
test('loaded resource sums, route identity, isolation and guaranteed arrival gaps fail closed', () => {
  const overloaded = evaluateQShellReservations({
    ...base,
    services: [...base.services, svc('C')],
  });
  assert.equal(overloaded.admitted, false);
  assert.equal(overloaded.devices[0]?.resources.lut, '120');
  const bad = { ...context('new', 'A'), minServiceArrivalGapTicks: 5, syndromeSchema: 'other' };
  const r = evaluateQShellReservations({
    ...base,
    contexts: [...base.contexts, bad],
    services: [{ ...base.services[0]!, contextIsolation: 'exclusive' }, base.services[1]!],
  });
  assert.deepEqual(r.contexts[1]?.primary.reasons, [
    'incompatible-service',
    'context-or-queue-capacity',
    'throughput',
  ]);
  assert.throws(
    () =>
      evaluateQShellReservations({
        ...base,
        contexts: [
          {
            ...base.contexts[0]!,
            route: { primaryServiceId: 'unknown', routeInTicks: 0, routeOutTicks: 0 },
          },
        ],
      }),
    /Unknown/,
  );
});

test('bounded serial round-robin service is cross-checked by independent event simulation', () => {
  let rng = 641;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const n = 1 + draw(4),
      s = 1 + draw(6),
      cycle = n * s;
    const streams = Array.from({ length: n }, () => {
      let t = draw(cycle);
      return Array.from({ length: 8 }, () => {
        const actual = t;
        t += cycle + draw(3);
        return actual;
      });
    });
    let now = 0,
      pointer = 0,
      available = 0,
      done = 0,
      maxWait = 0;
    const queues = Array.from({ length: n }, () => [] as number[]);
    const horizon = Math.max(...streams.flat()) + cycle + 1;
    while (now <= horizon) {
      for (const [i, arrivals] of streams.entries())
        if (arrivals.includes(now)) queues[i]!.push(now);
      if (now >= available) {
        for (let j = 0; j < n; j++) {
          const i = (pointer + j) % n;
          const arrival = queues[i]!.shift();
          if (arrival !== undefined) {
            maxWait = Math.max(maxWait, now - arrival);
            assert.ok(now + s - arrival <= cycle);
            pointer = (i + 1) % n;
            available = now + s;
            done++;
            break;
          }
        }
      }
      assert.ok(queues.every((q) => q.length <= 1));
      now++;
    }
    assert.equal(done, 8 * n);
    assert.ok(maxWait <= (n - 1) * s);
    const plan = evaluateQShellReservations({
      ...base,
      services: [{ ...svc('A', s), maxContexts: n, maxQueueRecords: n }],
      contexts: Array.from({ length: n }, (_, i) => ({
        ...context(String(i), 'A', cycle + 2),
        minServiceArrivalGapTicks: cycle,
      })),
    });
    assert.equal(plan.admitted, true);
    assert.equal(plan.contexts[0]?.primary.queueTicks, String((n - 1) * s));
  }
});
