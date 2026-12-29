import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyGoldilocksCurrentIslands as certify,
  classifyGoldilocksCurrentState as classify,
} from '../src/research/goldilocks-current-islands.js';
const r = { contextId: 'islands', ringQubits: 12, currentDistance: 4 };
test('prime-power translation character dimensions reproduce the paper N=12 example exactly', () => {
  const a = certify(r),
    b = certify({ ...r, currentDistance: 8 });
  assert.deepEqual(
    a.islands?.map((x) => x.dimension),
    ['1376', '2720'],
  );
  assert.equal(a.translationPower, 4);
  assert.deepEqual(
    b.islands?.map((x) => x.dimension),
    ['1376', '1360', '1360'],
  );
  assert.equal(
    certify({ ...r, currentDistance: 2 }).status,
    'odd-prime-power-criterion-unavailable',
  );
  const huge = certify({ ...r, ringQubits: 1200, currentDistance: 400 });
  assert.equal(huge.status, 'translation-islands-certified');
  assert.equal(
    huge.islands?.reduce((s, x) => s + BigInt(x.dimension), 0n),
    1n << 1200n,
  );
});
test('complete small parity grids have no identical exact sine signatures across island labels', () => {
  for (const [n, d] of [
    [6, 2],
    [10, 2],
    [12, 4],
    [12, 8],
  ] as const) {
    const q = { ...r, ringQubits: n, currentDistance: d },
      seen = new Map<string, number>();
    for (let mask = 0; mask < 2 ** n; mask++) {
      const occupiedModes = Array.from({ length: n }, (_, i) => i).filter(
          (i) => ((mask >> i) & 1) !== 0,
        ),
        grid = occupiedModes.length % 2 === 0 ? 'half-integer-even-parity' : 'integer-odd-parity';
      const a = classify(q, { grid, occupiedModes }),
        key = a.currentSignature.join(',');
      const old = seen.get(key);
      if (old !== undefined) assert.equal(old, a.islandLabel);
      seen.set(key, a.islandLabel);
    }
    assert.equal(new Set(seen.values()).size, certify(q).islands?.length);
  }
  assert.throws(() => classify(r, { grid: 'integer-odd-parity', occupiedModes: [0, 1] }), /parity/);
});
