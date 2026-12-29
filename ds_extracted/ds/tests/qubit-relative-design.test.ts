import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyQubitRelativeDesign,
  type RationalQubitUnitary,
} from '../src/research/qubit-relative-design.js';
const paulis = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => Number(i === j)),
);
const cliffords = [...paulis];
for (let a = 0; a < 4; a++)
  for (let b = a + 1; b < 4; b++)
    for (const s of [-1, 1])
      cliffords.push(Array.from({ length: 4 }, (_, i) => (i === a ? 1 : i === b ? s : 0)));
for (let k = 0; k < 8; k++)
  cliffords.push([1, ...Array.from({ length: 3 }, (_, j) => (k & (1 << j) ? 1 : -1))]);
const uniform = (qs: number[][]): RationalQubitUnitary[] =>
  qs.map((quaternion, i) => ({
    id: String(i),
    quaternion,
    probabilityNumerator: 1,
    probabilityDenominator: qs.length,
  }));
const base = {
  contextId: 'declared-qubit-gates',
  order: 2 as const,
  ensemble: uniform(cliffords),
  epsilonNumerator: 0,
  epsilonDenominator: 1,
  maxWork: 5_000_000,
  maxIntegerBits: 8192,
};
test('24 projective single-qubit Clifford elements exactly equal Haar second-moment Choi, Pauli ensemble does not', () => {
  assert.equal(cliffords.length, 24);
  const result = certifyQubitRelativeDesign(base);
  assert.equal(result.accepted, true);
  const reversed = certifyQubitRelativeDesign({
    ...base,
    ensemble: base.ensemble.slice().reverse(),
  });
  assert.deepEqual(reversed, result);
  assert.equal(
    certifyQubitRelativeDesign({ ...base, order: 1, ensemble: uniform(paulis) }).accepted,
    true,
  );
  assert.equal(
    certifyQubitRelativeDesign({
      ...base,
      ensemble: uniform(paulis),
      epsilonNumerator: 9,
      epsilonDenominator: 10,
    }).accepted,
    false,
  );
});
test('a one-percent identity admixture has exact relative second-design threshold nine percent', () => {
  const ensemble = uniform(cliffords).map((e) => ({
    ...e,
    probabilityNumerator: 99,
    probabilityDenominator: 2400,
  }));
  ensemble.push({
    id: 'bias',
    quaternion: [1, 0, 0, 0],
    probabilityNumerator: 1,
    probabilityDenominator: 100,
  });
  const at = certifyQubitRelativeDesign({
    ...base,
    ensemble,
    epsilonNumerator: 9,
    epsilonDenominator: 100,
  });
  assert.equal(at.accepted, true);
  const below = certifyQubitRelativeDesign({
    ...base,
    ensemble,
    epsilonNumerator: 8,
    epsilonDenominator: 100,
  });
  assert.notEqual(at.gateDigest, below.gateDigest);
  assert.equal(below.accepted, false);
  assert.equal(below.lower?.accepted, true);
  assert.equal(below.upper?.accepted, false);
});
test('invalid ensembles, unknown order and exhaustion cannot claim a relative design', () => {
  assert.throws(
    () => certifyQubitRelativeDesign({ ...base, ensemble: base.ensemble.slice(1) }),
    /normalize/,
  );
  assert.equal(certifyQubitRelativeDesign({ ...base, maxWork: 5 }).accepted, null);
});
