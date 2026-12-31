import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleDistributedBellDemand } from '../src/research/distributed-bell-demand-schedule.js';
test('remote wait postpones dependent demand without delaying independent channels; expired pair unused', () => {
  const gates = [
    { id: 'A', dataQubits: ['a', 'b'], durationTicks: 2, communicationQubit: 'C0' },
    { id: 'B', dataQubits: ['c', 'd'], durationTicks: 3, communicationQubit: 'C1' },
    { id: 'C', dataQubits: ['a'], durationTicks: 1, communicationQubit: null },
    { id: 'D', dataQubits: ['a', 'c'], durationTicks: 2, communicationQubit: 'C0' },
  ];
  const supply = [
    { id: 'old', communicationQubit: 'C0', availableAt: 0, expiresAt: 1 },
    { id: 'p1', communicationQubit: 'C0', availableAt: 4, expiresAt: 15 },
    { id: 'p2', communicationQubit: 'C1', availableAt: 0, expiresAt: 10 },
    { id: 'p3', communicationQubit: 'C0', availableAt: 5, expiresAt: 10 },
  ];
  // Make A ready only at tick 2: old pair expires before actual demand.
  const r = {
    gates: [{ id: 'pre', dataQubits: ['b'], durationTicks: 2, communicationQubit: null }, ...gates],
    supply,
    horizonTicks: 20,
    maximumWork: 10000,
  };
  const p = scheduleDistributedBellDemand(r);
  assert.equal(p.status, 'certified-distributed-Bell-demand-timing');
  assert.equal(p.certificate?.makespanTicks, 9);
  assert.equal(p.certificate?.totalEntanglementWaitTicks, 2);
  assert.deepEqual(p.certificate?.usedPairIds, ['p1', 'p2', 'p3']);
  assert.equal(p.certificate?.timings.find((t) => t.gateId === 'D')?.readyAt, 7);
  assert.equal(
    scheduleDistributedBellDemand({ ...r, horizonTicks: 8 }).status,
    'distributed-Bell-deadline-or-supply-withheld',
  );
});
