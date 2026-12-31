import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleDistributedBellDemand } from '../src/research/distributed-bell-demand-schedule.js';
import { verifyDistributedBellDemandSchedule } from '../src/research/distributed-bell-demand-schedule-replay.js';
test('independent FIFO and dependency replay rejects an early/expired pair claim', () => {
  const gates = [
    { id: 'A', dataQubits: ['a', 'b'], durationTicks: 2, communicationQubit: 'C0' },
    { id: 'B', dataQubits: ['c', 'd'], durationTicks: 3, communicationQubit: 'C0' },
    { id: 'C', dataQubits: ['a'], durationTicks: 1, communicationQubit: null },
  ];
  const supply = [
    { id: 'p1', communicationQubit: 'C0', availableAt: 2, expiresAt: 15 },
    { id: 'p2', communicationQubit: 'C0', availableAt: 1, expiresAt: 3 },
    { id: 'p3', communicationQubit: 'C0', availableAt: 6, expiresAt: 12 },
  ];
  const r = { gates, supply, horizonTicks: 20, maximumWork: 10000 },
    p = scheduleDistributedBellDemand(r),
    v = verifyDistributedBellDemandSchedule(r, p);
  assert.equal(v.status, 'verified-distributed-Bell-demand-timing');
  assert.equal(v.certificate?.totalCommunicationQueueWaitTicks, 3);
  assert.equal(v.certificate?.totalEntanglementWaitTicks, 1);
  assert.ok(p.certificate);
  const t = p.certificate.timings[1]!;
  assert.equal(
    verifyDistributedBellDemandSchedule(r, {
      ...p,
      certificate: {
        ...p.certificate,
        timings: [
          p.certificate.timings[0]!,
          { ...t, pairId: 'p2' },
          ...p.certificate.timings.slice(2),
        ],
      },
    }).status,
    'proof-mismatch',
  );
});
