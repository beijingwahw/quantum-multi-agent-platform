import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyCssDistance } from '../src/research/css-distance.js';
import { buildTwistedBicycleCode } from '../src/research/twisted-bicycle.js';
const p = (x: number, y: number) => ({ x, y });
test('checked X-Z exchange transfers exact distance and supplies a weight-preserving certificate without duplicate work', () => {
  const b = buildTwistedBicycleCode({
    periodA: p(3, 0),
    periodB: p(0, 2),
    f: [p(0, 0), p(1, 0)],
    g: [p(0, 0), p(0, 1)],
  });
  const request = {
    qubits: b.n,
    xChecks: b.xChecks,
    zChecks: b.zChecks,
    maxWeight: 5,
    maxCombinationsPerDirection: 100000,
    maxHalfRecords: 10000,
    automorphisms: b.translationGenerators,
  };
  const reference = certifyCssDistance(request);
  const fast = certifyCssDistance({ ...request, xzDualityPermutation: b.xzDualityPermutation });
  assert.equal(reference.exactDistance, 2);
  assert.equal(fast.exactDistance, reference.exactDistance);
  assert.deepEqual([fast.x.lowerBound, fast.z.lowerBound], [2, 2]);
  assert.equal(fast.z.combinations, 0);
  assert.equal(fast.verifiedXzDuality?.zDistanceDerivedFromX, true);
  assert.equal(fast.z.witness!.split('').filter((v) => v === '1').length, 2);
  const mapped = Array.from({ length: b.n }, () => '0');
  [...fast.x.witness!].forEach((v, i) => {
    mapped[b.xzDualityPermutation[i]!] = v;
  });
  assert.equal(fast.z.witness, mapped.join(''));
});
test('reject false exchange even when X and Z ranks agree, and reject invalid supplied Z witnesses', () => {
  const base = {
    qubits: 4,
    xChecks: ['1100'],
    zChecks: ['0011'],
    maxWeight: 4,
    maxCombinationsPerDirection: 10000,
    maxHalfRecords: 1000,
  };
  assert.throws(
    () => certifyCssDistance({ ...base, xzDualityPermutation: [0, 1, 2, 3] }),
    /exchange/,
  );
  assert.throws(
    () => certifyCssDistance({ ...base, xzDualityPermutation: [0, 0, 2, 3] }),
    /permutation/,
  );
  const swapped = { ...base, xzDualityPermutation: [2, 3, 0, 1] };
  assert.throws(() => certifyCssDistance({ ...swapped, upperWitnessZ: '0011' }), /trivial/);
  assert.throws(
    () => certifyCssDistance({ ...swapped, upperWitnessX: '1100', upperWitnessZ: '1000' }),
    /trivial|syndrome/,
  );
  assert.equal(certifyCssDistance(swapped).exactDistance, 1);
});
test('bounded proof is transferred without upgrading incomplete layer to exact', () => {
  const h = ['1111000', '1100110', '1010101'];
  const r = certifyCssDistance({
    qubits: 7,
    xChecks: h,
    zChecks: h,
    maxWeight: 4,
    maxCombinationsPerDirection: 1,
    maxHalfRecords: 100,
    xzDualityPermutation: [0, 1, 2, 3, 4, 5, 6],
  });
  assert.equal(r.exactDistance, null);
  assert.equal(r.x.lowerBound, r.z.lowerBound);
  assert.equal(r.z.combinations, 0);
  assert.equal(r.z.status, 'budget-exceeded');
});

test('24 small twisted bicycle codes match independently enumerated directional distances', () => {
  let seed = 381;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let t = 0; t < 24; t++) {
    const b = buildTwistedBicycleCode({
      periodA: p(2, t % 2),
      periodB: p(0, 2 + (t % 2)),
      f: Array.from({ length: 3 }, () => p(((rand() >>> 8) % 5) - 2, ((rand() >>> 8) % 5) - 2)),
      g: Array.from({ length: 3 }, () => p(((rand() >>> 8) % 5) - 2, ((rand() >>> 8) % 5) - 2)),
    });
    const req = {
      qubits: b.n,
      xChecks: b.xChecks,
      zChecks: b.zChecks,
      maxWeight: b.n,
      maxCombinationsPerDirection: 200000,
      maxHalfRecords: 10000,
    };
    const plain = certifyCssDistance(req);
    const fast = certifyCssDistance({ ...req, xzDualityPermutation: b.xzDualityPermutation });
    assert.equal(plain.x.exactDistance, plain.z.exactDistance);
    assert.equal(fast.x.exactDistance, plain.x.exactDistance);
    assert.equal(fast.z.exactDistance, plain.z.exactDistance);
    assert.equal(fast.z.combinations, 0);
  }
});
