import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeDecoderCheckMemoryBanks as bank,
  type DecoderCheckMemoryBankRequest,
} from '../src/research/decoder-check-memory-banks.js';
const r: DecoderCheckMemoryBankRequest = {
  contextId: 'rapids',
  checks: ['a', 'b', 'c', 'd', 'e', 'f'],
  simultaneousReads: [{ id: 'q', checkIds: ['a', 'b', 'c', 'd', 'e', 'f'] }],
  maximumBanks: 6,
  entriesPerBank: 6,
  readPortsPerBank: 1,
  maxWork: 100000,
};
test('six concurrent syndrome checks need six one-port banks or three two-port banks', () => {
  assert.equal(bank(r).minimumBanks, 6);
  assert.equal(bank({ ...r, readPortsPerBank: 2 }).minimumBanks, 3);
  assert.equal(bank({ ...r, maximumBanks: 5 }).minimumBanks, null);
  assert.throws(() => bank({ ...r, maxWork: 1 }), /work/);
});
test('64 small bank populations agree with an independent exhaustive assignment census', () => {
  for (let trial = 0; trial < 64; trial++) {
    const n = 2 + (trial % 4),
      checks = Array.from({ length: n }, (_, i) => String(i)),
      ports = 1 + (trial % 2),
      capacity = 1 + (trial % 3),
      groups = Array.from({ length: n }, (_, i) => ({
        id: String(i),
        checkIds: checks.filter((_c, j) => (trial * 7 + i * 3 + j * 11 + i * j) % 5 < 3),
      })).filter((g) => g.checkIds.length > 0);
    let minimum = null as number | null;
    for (let k = 1; k <= n; k++) {
      let possible = false;
      for (let word = 0; word < k ** n; word++) {
        const a = checks.map((_c, i) => Math.floor(word / k ** i) % k);
        if (
          Array.from({ length: k }, (_, b) => a.filter((x) => x === b).length).some(
            (x) => x > capacity,
          )
        )
          continue;
        if (
          groups.some((g) =>
            Array.from(
              { length: k },
              (_, b) => g.checkIds.filter((c) => a[Number(c)] === b).length,
            ).some((x) => x > ports),
          )
        )
          continue;
        possible = true;
        break;
      }
      if (possible) {
        minimum = k;
        break;
      }
    }
    assert.equal(
      bank({
        ...r,
        checks,
        simultaneousReads: groups,
        maximumBanks: n,
        entriesPerBank: capacity,
        readPortsPerBank: ports,
      }).minimumBanks,
      minimum,
    );
  }
});
