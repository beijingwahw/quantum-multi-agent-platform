import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleDistributedBellDemand } from '../src/research/distributed-bell-demand-schedule.js';
import { verifyDistributedBellDemandSchedule } from '../src/research/distributed-bell-demand-schedule-replay.js';
test('48 deterministic dependency/communication FIFO schedules agree with independent earliest-pair replay', () => {
  let seed = 0x512151;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let fixture = 0; fixture < 48; fixture++) {
    const gates = Array.from({ length: 8 }, (_, i) => {
      const a = (next() >>> 24) % 5,
        b = (a + 1 + ((next() >>> 24) % 4)) % 5,
        remote = (next() >>> 24) % 3 !== 0;
      return {
        id: 'g' + i,
        dataQubits: remote ? ['q' + a, 'q' + b] : ['q' + a],
        durationTicks: 1 + ((next() >>> 24) % 3),
        communicationQubit: remote ? 'C' + ((next() >>> 24) % 2) : null,
      };
    });
    const channels = [
        ...new Set(
          gates.flatMap((g) => (g.communicationQubit === null ? [] : [g.communicationQubit])),
        ),
      ],
      supply = channels.flatMap((c) =>
        Array.from({ length: 8 }, (_, i) => {
          const availableAt = (next() >>> 24) % 7;
          return { id: c + 'p' + i, communicationQubit: c, availableAt, expiresAt: 60 };
        }),
      ),
      r = { gates, supply, horizonTicks: 50, maximumWork: 100000 },
      p = scheduleDistributedBellDemand(r),
      v = verifyDistributedBellDemandSchedule(r, p);
    assert.equal(
      v.status,
      'verified-distributed-Bell-demand-timing',
      JSON.stringify({ fixture, r, p, v }),
    );
  }
});
