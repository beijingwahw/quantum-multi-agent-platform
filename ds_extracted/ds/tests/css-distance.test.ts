import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyCssDistance, type CssDistanceRequest } from '../src/research/css-distance.js';
const steane: CssDistanceRequest = {
  qubits: 7,
  xChecks: ['1111000', '1100110', '1010101'],
  zChecks: ['1111000', '1100110', '1010101'],
  maxWeight: 5,
  maxCombinationsPerDirection: 100000,
  maxHalfRecords: 10000,
};
test('Steane code distance three proven by exact bounded meet-in-middle', () => {
  const r = certifyCssDistance(steane);
  assert.equal(r.k, 1);
  assert.equal(r.exactDistance, 3);
  assert.equal(r.x.exactDistance, 3);
  assert.equal(r.z.exactDistance, 3);
});
test('automorphism must preserve both row spaces and reduces orbit anchors', () => {
  const base: CssDistanceRequest = {
    qubits: 4,
    xChecks: ['1111'],
    zChecks: ['1111'],
    maxWeight: 4,
    maxCombinationsPerDirection: 10000,
    maxHalfRecords: 1000,
    automorphisms: [[1, 2, 3, 0]],
  };
  const r = certifyCssDistance(base);
  assert.equal(r.exactDistance, 2);
  assert.deepEqual(r.orbitAnchors, [0]);
  assert.throws(
    () => certifyCssDistance({ ...steane, automorphisms: [[1, 0, 2, 3, 4, 5, 6]] }),
    /does not preserve/,
  );
});
test('budget exhaustion preserves only completed weight layers; invalid supplied witness rejected', () => {
  const r = certifyCssDistance({ ...steane, maxCombinationsPerDirection: 1 });
  assert.equal(r.x.status, 'budget-exceeded');
  assert.equal(r.x.lowerBound, 1);
  assert.throws(() => certifyCssDistance({ ...steane, upperWitnessX: '1111000' }), /trivial/);
});
test('30 seeded small CSS exact distances match brute enumeration of all Pauli supports', () => {
  let state = 261240289;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const n = 6,
    all = (1 << n) - 1,
    indices = Array.from({ length: n }, (_, i) => i);
  const parity = (v: number) => {
    let p = 0;
    while (v) {
      v &= v - 1;
      p ^= 1;
    }
    return p;
  };
  const wt = (v: number) => {
    let c = 0;
    while (v) {
      v &= v - 1;
      c++;
    }
    return c;
  };
  const span = (rows: number[]) => {
    const s = new Set([0]);
    for (const row of rows) for (const v of [...s]) s.add(v ^ row);
    return s;
  };
  const str = (v: number) => indices.map((i) => (v & (1 << i) ? '1' : '0')).join('');
  for (let t = 0; t < 30; t++) {
    const x = [next() & all, next() & all],
      nx = Array.from({ length: all + 1 }, (_, i) => i).filter((v) =>
        x.every((q) => parity(q & v) === 0),
      );
    const z = [nx[next() % nx.length]!, nx[next() % nx.length]!],
      sx = span(x),
      sz = span(z);
    const oracleX = Math.min(
      ...Array.from({ length: all }, (_, i) => i + 1)
        .filter((v) => !sx.has(v) && z.every((q) => parity(q & v) === 0))
        .map(wt),
    );
    const oracleZ = Math.min(
      ...Array.from({ length: all }, (_, i) => i + 1)
        .filter((v) => !sz.has(v) && x.every((q) => parity(q & v) === 0))
        .map(wt),
    );
    const r = certifyCssDistance({
      qubits: n,
      xChecks: x.map(str),
      zChecks: z.map(str),
      maxWeight: n,
      maxCombinationsPerDirection: 100000,
      maxHalfRecords: 10000,
    });
    assert.equal(r.x.exactDistance, Number.isFinite(oracleX) ? oracleX : null);
    assert.equal(r.z.exactDistance, Number.isFinite(oracleZ) ? oracleZ : null);
  }
});

test('information-set search provides only verified upper witnesses even with an exhausted work budget', () => {
  const r = certifyCssDistance({
    ...steane,
    upperSearch: { seed: 42, trials: 20, maxWork: 100000 },
  });
  assert.equal(r.exactDistance, 3);
  assert.ok(r.x.upperSearch?.trials === 20);
  const limited = certifyCssDistance({
    ...steane,
    upperSearch: { seed: 42, trials: 20, maxWork: 1 },
  });
  assert.equal(limited.exactDistance, 3);
  assert.equal(limited.x.upperSearch?.budgetExhausted, true);
});
