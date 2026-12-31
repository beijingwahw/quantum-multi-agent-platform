import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateFiniteFtqcCycleFeedbackNetwork,
  type FiniteFtqcCycleFeedbackNetworkRequest,
} from '../src/research/finite-ftqc-cycle-feedback-network.js';
import { verifyFiniteFtqcCycleFeedbackNetwork } from '../src/research/finite-ftqc-cycle-feedback-network-replay.js';
test('finite paper-style 20 x 1500-byte packets reproduce 1200/120/12 tick serialization transition', () => {
  for (const [bitsPerSecond, serial] of [
    [1e9, 1200],
    [10e9, 120],
    [100e9, 12],
  ] as const) {
    for (const interval of [serial + 1, serial, serial - 1]) {
      const r: FiniteFtqcCycleFeedbackNetworkRequest = {
        tickNanoseconds: 10,
        ingress: { bitsPerSecond, propagationTicks: 0 },
        egress: { bitsPerSecond, propagationTicks: 0 },
        decoderLanes: 1,
        runtimeProcessingDelayTicks: 0,
        packets: Array.from({ length: 20 }, (_, i) => ({
          id: 'p' + i,
          measurementReadyTick: i * interval,
          syndromeBytes: 1500,
          decoderServiceTicks: 1,
          feedback: null,
        })),
        maximumWork: 100000,
      };
      const p = simulateFiniteFtqcCycleFeedbackNetwork(r);
      assert.ok(p.certificate);
      const q = 19 * Math.max(0, serial - interval);
      assert.equal(p.certificate.maximumIngressQueueTicks, String(q));
      assert.equal(p.certificate.maximumIngressLatencyTicks, String(serial + q));
      assert.equal(
        verifyFiniteFtqcCycleFeedbackNetwork(r, p).status,
        'verified-declared-FTQC-cycle-feedback-network',
      );
    }
  }
});
test('heterogeneous decoder completion order controls FIFO return and sequencer deadline', () => {
  const r: FiniteFtqcCycleFeedbackNetworkRequest = {
    tickNanoseconds: 1,
    ingress: { bitsPerSecond: 8e9, propagationTicks: 0 },
    egress: { bitsPerSecond: 8e9, propagationTicks: 0 },
    decoderLanes: 2,
    runtimeProcessingDelayTicks: 0,
    maximumWork: 1000,
    packets: [
      {
        id: 'slow',
        measurementReadyTick: 0,
        syndromeBytes: 1,
        decoderServiceTicks: 10,
        feedback: { bytes: 1, waitStartTick: 3, latestValidTick: 11 },
      },
      {
        id: 'fast',
        measurementReadyTick: 0,
        syndromeBytes: 1,
        decoderServiceTicks: 1,
        feedback: { bytes: 5, waitStartTick: 3, latestValidTick: 8 },
      },
    ],
  };
  const p = simulateFiniteFtqcCycleFeedbackNetwork(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.rows.map((x) => x.feedback?.validTick),
    ['12', '8'],
  );
  assert.deepEqual(p.certificate.missedFeedbackIds, ['slow']);
  assert.equal(p.certificate.maximumSequencerWaitTicks, '9');
  assert.equal(
    verifyFiniteFtqcCycleFeedbackNetwork(r, p).status,
    'verified-declared-FTQC-cycle-feedback-network',
  );
  const bad = structuredClone(p);
  Object.defineProperty(bad.certificate.rows[0]!.feedback!, 'validTick', { value: '11' });
  assert.equal(verifyFiniteFtqcCycleFeedbackNetwork(r, bad).status, 'proof-mismatch');
  assert.equal(simulateFiniteFtqcCycleFeedbackNetwork({ ...r, maximumWork: 1 }).certificate, null);
});
test('64 finite seeded workloads agree with independent one-tick event stepping and replay', () => {
  let seed = 47623;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let s = 0; s < 64; s++) {
    let arrival = 0;
    const r: FiniteFtqcCycleFeedbackNetworkRequest = {
      tickNanoseconds: 1,
      ingress: { bitsPerSecond: 8e9, propagationTicks: rand(3) },
      egress: { bitsPerSecond: 8e9, propagationTicks: rand(3) },
      decoderLanes: 1 + rand(4),
      runtimeProcessingDelayTicks: rand(3),
      maximumWork: 10000,
      packets: Array.from({ length: 8 }, (_, i) => {
        arrival += rand(4);
        return {
          id: 'p' + i,
          measurementReadyTick: arrival,
          syndromeBytes: 1 + rand(3),
          decoderServiceTicks: 1 + rand(8),
          feedback:
            rand(3) === 0
              ? null
              : { bytes: 1 + rand(5), waitStartTick: arrival + 2, latestValidTick: arrival + 12 },
        };
      }),
    };
    const p = simulateFiniteFtqcCycleFeedbackNetwork(r);
    assert.ok(p.certificate);
    const rows = Array.from({ length: r.packets.length }, () => ({
        ingressStart: -1,
        ready: -1,
        lane: -1,
        decodeStart: -1,
        decodeEnd: -1,
        egressStart: -1,
        valid: -1,
      })),
      free = Array<number>(r.decoderLanes).fill(0);
    let next = 0,
      decoderNext = 0,
      ingressFree = 0,
      egressFree = 0;
    for (let tick = 0; tick < 200; tick++) {
      if (
        next < r.packets.length &&
        tick >= ingressFree &&
        r.packets[next]!.measurementReadyTick <= tick
      ) {
        const row = rows[next]!,
          x = r.packets[next]!;
        row.ingressStart = tick;
        ingressFree = tick + x.syndromeBytes;
        row.ready = ingressFree + r.ingress.propagationTicks;
        next++;
      }
      while (
        decoderNext < r.packets.length &&
        rows[decoderNext]!.ready >= 0 &&
        rows[decoderNext]!.ready <= tick
      ) {
        const idle = free
          .map((at, lane) => ({ at, lane }))
          .filter((x) => x.at <= tick)
          .sort((a, b) => a.at - b.at || a.lane - b.lane)[0];
        if (!idle) break;
        const row = rows[decoderNext]!,
          x = r.packets[decoderNext]!;
        row.lane = idle.lane;
        row.decodeStart = tick;
        row.decodeEnd = tick + x.decoderServiceTicks;
        free[idle.lane] = row.decodeEnd;
        decoderNext++;
      }
      if (tick >= egressFree) {
        const ready = rows
          .map((row, i) => ({ row, i, at: row.decodeEnd + r.runtimeProcessingDelayTicks }))
          .filter(
            (x) =>
              x.row.decodeEnd >= 0 &&
              x.at <= tick &&
              x.row.egressStart < 0 &&
              r.packets[x.i]!.feedback !== null,
          )
          .sort((a, b) => a.at - b.at || a.i - b.i)[0];
        if (ready) {
          ready.row.egressStart = tick;
          egressFree = tick + r.packets[ready.i]!.feedback!.bytes;
          ready.row.valid = egressFree + r.egress.propagationTicks;
        }
      }
    }
    assert.deepEqual(
      p.certificate.rows.map((x) => [
        Number(x.ingressStartTick),
        Number(x.decoderReadyTick),
        x.decoderLane,
        Number(x.decoderStartTick),
        Number(x.decoderCompleteTick),
        x.feedback ? Number(x.feedback.egressStartTick) : -1,
        x.feedback ? Number(x.feedback.validTick) : -1,
      ]),
      rows.map((x) => [
        x.ingressStart,
        x.ready,
        x.lane,
        x.decodeStart,
        x.decodeEnd,
        x.egressStart,
        x.valid,
      ]),
    );
    assert.equal(
      verifyFiniteFtqcCycleFeedbackNetwork(r, p).status,
      'verified-declared-FTQC-cycle-feedback-network',
    );
  }
});
