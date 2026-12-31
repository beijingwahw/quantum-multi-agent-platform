import test from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeQShellRoutes as optimize,
  type QShellRouteOptimizationRequest,
} from '../src/research/qshell-route-optimization.js';
import {
  evaluateQShellReservations,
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
test('exact mandatory co-allocation chooses different loaded services to maximize strict deadline slack', () => {
  const result = optimize(base);
  assert.equal(result.status, 'optimal');
  assert.deepEqual(result.best?.candidateIndices, [0, 1]);
  assert.equal(result.best?.minimumSlackTicks, '8');
  assert.equal(result.best?.sumWorstRouteLatencyTicks, '8');
  assert.equal(result.best?.report.admitted, true);
  assert.equal(optimize({ ...base, maxEvaluations: 1 }).status, 'budget-exhausted');
});
test('fallback reservations and strict deadlines can leave no feasible mandatory allocation', () => {
  const only = {
    ...route('A'),
    fallback: { serviceId: 'B', activationCutoffTicks: 3, routeInTicks: 1, routeOutTicks: 0 },
  };
  const result = optimize({
    ...base,
    contexts: [
      { context: c('a', 10), candidates: [only] },
      { context: c('b', 10), candidates: [only] },
    ],
  });
  assert.equal(result.status, 'all-contexts-infeasible');
  assert.equal(result.best, null);
});
test('32 exhaustive explicit route-product censuses match the bounded optimum', () => {
  let seed = 456;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 32; trial++) {
    const { contexts: _, maxEvaluations: __, ...template } = base;
    const services = [service('A', 1 + random(4)), service('B', 1 + random(4))];
    const contexts = Array.from({ length: 3 }, (_, i) => ({
      context: c(String(i), 5 + random(8)),
      candidates: [
        { ...route('A'), routeOutTicks: random(3) },
        { ...route('B'), routeOutTicks: random(3) },
      ],
    }));
    const result = optimize({ ...base, contexts, services });
    let best: { slack: bigint; sum: bigint } | null = null;
    for (let m = 0; m < 8; m++) {
      const report = evaluateQShellReservations({
        ...template,
        services,
        contexts: contexts.map((x, i) => ({ ...x.context, route: x.candidates[(m >> i) & 1]! })),
      });
      if (!report.admitted) continue;
      const latencies = report.contexts.map((x) => BigInt(x.primary.latencyTicks)),
        slack = latencies
          .map((v, i) => BigInt(contexts[i]!.context.decodingDeadlineTicks) - v)
          .reduce((a, b) => (a < b ? a : b)),
        sum = latencies.reduce((a, b) => a + b, 0n);
      if (best === null || slack > best.slack || (slack === best.slack && sum < best.sum))
        best = { slack, sum };
    }
    assert.equal(result.best?.minimumSlackTicks ?? null, best?.slack.toString() ?? null);
    assert.equal(result.best?.sumWorstRouteLatencyTicks ?? null, best?.sum.toString() ?? null);
  }
});
