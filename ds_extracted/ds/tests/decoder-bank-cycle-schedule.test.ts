import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeDecoderBankCycleSchedule as plan,
  type DecoderBankCycleScheduleRequest,
} from '../src/research/decoder-bank-cycle-schedule.js';
const r: DecoderBankCycleScheduleRequest = {
  contextId: 'bank',
  checks: ['a', 'b', 'c'],
  groups: [
    { id: 'ab', checkIds: ['a', 'b'], frequency: 10 },
    { id: 'bc', checkIds: ['b', 'c'], frequency: 10 },
    { id: 'ac', checkIds: ['a', 'c'], frequency: 1 },
  ],
  banks: 2,
  entriesPerBank: 2,
  readPortsPerBank: 1,
  maxWork: 100000,
};
test('hot read pairs receive different banks while rare conflict costs one extra cycle', () => {
  const a = plan(r);
  assert.equal(a.minimumWeightedCycles, '22');
  assert.equal(a.peakReadCycles, 2);
  assert.equal(a.witness?.find((g) => g.id === 'ac')?.cycles, 2);
  assert.equal(plan({ ...r, entriesPerBank: 1 }).status, 'storage-cap-infeasible');
});
test('40 independent full assignment populations agree with the minimum weighted read cycles', () => {
  for (let trial = 0; trial < 40; trial++) {
    const n = 3 + (trial % 3),
      k = 2 + (trial % 2),
      checks = Array.from({ length: n }, (_, i) => String(i)),
      ports = 1 + (trial % 2),
      groups = Array.from({ length: n }, (_, i) => ({
        id: String(i),
        checkIds: checks.filter((_c, j) => (i * 3 + j * 7 + trial * i * j + trial) % 5 < 3),
        frequency: 1 + ((i * trial) % 5),
      })).filter((g) => g.checkIds.length > 0);
    let best = Infinity;
    for (let word = 0; word < k ** n; word++) {
      const a = checks.map((_c, i) => Math.floor(word / k ** i) % k);
      const cost = groups.reduce(
        (v, g) =>
          v +
          g.frequency *
            Math.max(
              ...Array.from({ length: k }, (_, b) =>
                Math.ceil(g.checkIds.filter((c) => a[Number(c)] === b).length / ports),
              ),
            ),
        0,
      );
      best = Math.min(best, cost);
    }
    assert.equal(
      plan({ ...r, checks, groups, banks: k, entriesPerBank: n, readPortsPerBank: ports })
        .minimumWeightedCycles,
      String(best),
    );
  }
});
