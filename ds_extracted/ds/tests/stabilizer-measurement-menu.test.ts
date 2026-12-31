import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyStabilizerMeasurementMenu } from '../src/research/stabilizer-measurement-menu.js';
const observable = [
  { pauli: 'XX', coefficient: 1 },
  { pauli: 'YY', coefficient: 1 },
  { pauli: 'ZZ', coefficient: 1 },
];
const eps = { numerator: 1, denominator: 100 };
const product = [
  { id: 'X', generators: ['XI', 'IX'] },
  { id: 'Y', generators: ['YI', 'IY'] },
  { id: 'Z', generators: ['ZI', 'IZ'] },
];
test('Bell subgroup sign and Parseval distinguish exact joint visibility from product menu', () => {
  const a = certifyStabilizerMeasurementMenu({
    qubits: 2,
    observable,
    settings: product,
    epsilon: eps,
  });
  const b = certifyStabilizerMeasurementMenu({
    qubits: 2,
    observable,
    settings: [{ id: 'Bell', generators: ['XX', 'ZZ'] }],
    epsilon: eps,
  });
  assert.equal(a.status, 'finite-menu-copy-lower-bound');
  assert.equal(a.maxMeanSquareDiagonal, '1');
  assert.equal(a.copiesLowerBound, '625');
  assert.equal(b.deltaMenu, '9');
  assert.equal(b.maxMeanSquareDiagonal, '3');
  assert.equal(b.copiesLowerBound, '209');
  assert.equal(b.peakOnlyCopiesLowerBound, '70');
  assert.deepEqual(b.invisibleTerms, []);
  // Explicit diagonal from matrix eigenvalues 1,1,1,-3 verifies the KL
  // upper bound used by the adaptive chain without assuming fixed settings.
  const amp = 1 / 150;
  const kl = [1, 1, 1, -3].reduce(
    (sum, d) => sum + ((1 + amp * d) / 4) * Math.log((1 + amp * d) / (1 - amp * d)),
    0,
  );
  assert.ok(kl <= 8 * amp * amp * 3);
});
test('invisible Pauli implies exact indistinguishability, not merely high sample complexity', () => {
  const r = certifyStabilizerMeasurementMenu({
    qubits: 1,
    observable: [
      { pauli: 'I', coefficient: 7 },
      { pauli: 'Z', coefficient: 2 },
    ],
    settings: [{ id: 'X', generators: ['X'] }],
    epsilon: { numerator: 1, denominator: 10 },
  });
  assert.equal(r.status, 'invisible-observable-witness');
  assert.equal(r.identityOffset, '7');
  assert.equal(r.deltaMenu, '0');
  assert.equal(r.impossibleWitness?.pauli, 'Z');
  assert.equal(r.copiesLowerBound, null);
  const constant = certifyStabilizerMeasurementMenu({
    qubits: 1,
    observable: [{ pauli: 'I', coefficient: 7 }],
    settings: [{ id: 'X', generators: ['X'] }],
    epsilon: eps,
  });
  assert.equal(constant.status, 'constant-known');
  assert.equal(constant.copiesLowerBound, '0');
});
test('incomplete, noncommuting and dependent bases cannot support a lower-bound certificate', () => {
  for (const generators of [['XI'], ['XI', 'ZI'], ['XI', 'XI']])
    assert.throws(
      () =>
        certifyStabilizerMeasurementMenu({
          qubits: 2,
          observable,
          settings: [{ id: 'bad', generators }],
          epsilon: eps,
        }),
      /basis/,
    );
  assert.throws(
    () =>
      certifyStabilizerMeasurementMenu({
        qubits: 2,
        observable: [...observable, observable[0]!],
        settings: product,
        epsilon: eps,
      }),
    /duplicate/,
  );
  const large = certifyStabilizerMeasurementMenu({
    qubits: 2,
    observable,
    settings: product,
    epsilon: { numerator: 10, denominator: 1 },
  });
  assert.equal(large.status, 'perturbation-not-admitted');
  assert.equal(large.copiesLowerBound, null);
});
test('24 independent small product basis spectra match direct Pauli-outcome polynomial enumeration', () => {
  let seed = 19;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 8;
  };
  const alphabet = ['I', 'X', 'Y', 'Z'];
  for (let trial = 0; trial < 24; trial++) {
    const n = 3,
      paulis = ['X', 'Y', 'Z'],
      axis = Array.from({ length: n }, () => paulis[next() % 3]!);
    const generators = axis.map((a, i) =>
      Array.from({ length: n }, (_, j) => (j === i ? a : 'I')).join(''),
    );
    const terms = new Map<string, number>();
    for (let k = 0; k < 20; k++)
      terms.set(Array.from({ length: n }, () => alphabet[next() % 4]!).join(''), (next() % 13) - 6);
    const obs = [...terms].map(([pauli, coefficient]) => ({ pauli, coefficient }));
    const visible = obs.filter(
      (t) =>
        t.pauli !== 'III' &&
        t.coefficient !== 0 &&
        [...t.pauli].every((p, q) => p === 'I' || p === axis[q]),
    );
    const diag = Array.from({ length: 2 ** n }, (_, b) =>
      visible.reduce(
        (sum, t) =>
          sum +
          t.coefficient *
            [...t.pauli].reduce((sign, p, q) => (p !== 'I' && (b >> q) & 1 ? -sign : sign), 1),
        0,
      ),
    );
    const r = certifyStabilizerMeasurementMenu({
      qubits: n,
      observable: obs,
      settings: [{ id: 'p', generators }],
      epsilon: eps,
    });
    assert.equal(r.deltaMenu, String(Math.max(...diag.map((d) => d * d))));
    assert.equal(r.maxMeanSquareDiagonal, String(diag.reduce((a, d) => a + d * d, 0) / 2 ** n));
  }
});
