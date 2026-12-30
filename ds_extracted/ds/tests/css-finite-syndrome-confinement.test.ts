import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteSyndromeConfinement } from '../src/research/css-finite-syndrome-confinement.js';
const r = {
  qubits: 2,
  xChecks: [],
  zChecks: ['11', '10'],
  scale: 2,
  maxSyndromeStates: 100,
  maxTransitions: 1000,
};
test('finite same-syndrome minimum-weight confinement can require two-site error for a one-check syndrome', () => {
  const p = certifyCssFiniteSyndromeConfinement(r);
  assert.equal(p.status, 'certified-finite');
  assert.equal(p.certificate?.syndromeStates, 4);
  assert.equal(p.certificate?.kappaNumerator, '2');
  assert.equal(p.certificate?.kappaDenominator, '1');
  assert.equal(p.certificate?.witnessPauli, 'XX');
  assert.equal(p.certificate?.witnessReducedWeight, 2);
  const first = certifyCssFiniteSyndromeConfinement({ ...r, scale: 1 });
  assert.equal(first.certificate?.kappaNumerator, '1');
  assert.equal(first.certificate?.syndromeStates, 3);
  assert.equal(
    certifyCssFiniteSyndromeConfinement({ ...r, maxSyndromeStates: 1 }).certificate,
    null,
  );
});
test('full Pauli syndrome graph correctly handles Y and agrees with independent small exhaustive physical Pauli census', () => {
  const input = { ...r, qubits: 4, xChecks: ['1111'], zChecks: ['1111'], scale: 4 };
  const p = certifyCssFiniteSyndromeConfinement(input);
  assert.equal(p.certificate?.syndromeStates, 4);
  assert.equal(p.certificate?.kappaNumerator, '1');
  let seed = 18;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let j = 0; j < 16; j++) {
    const n = 4,
      zChecks = Array.from({ length: 3 }, () =>
        Array.from({ length: n }, () => draw(2)).join(''),
      ).filter((x) => x.includes('1'));
    if (!zChecks.length) continue;
    const a = certifyCssFiniteSyndromeConfinement({ ...r, qubits: n, zChecks, scale: 3 });
    const expected = new Map<string, number>();
    for (let k = 0; k < 4 ** n; k++) {
      let syndrome = 0,
        weight = 0;
      for (let i = 0; i < n; i++) {
        const e = (k >> (2 * i)) & 3;
        if (e !== 0) weight++;
        if ((e & 1) !== 0)
          for (const [j, row] of zChecks.entries()) if (row[i] === '1') syndrome ^= 1 << j;
      }
      const key = syndrome.toString(16);
      if (weight < (expected.get(key) ?? Infinity)) expected.set(key, weight);
    }
    assert.deepEqual(
      new Map(a.certificate?.population.map((x) => [x.syndrome, x.reducedWeight])),
      new Map([...expected].filter(([, w]) => w <= 3)),
    );
  }
  assert.throws(
    () => certifyCssFiniteSyndromeConfinement({ ...r, xChecks: ['01'] }),
    /Noncommuting/,
  );
});
