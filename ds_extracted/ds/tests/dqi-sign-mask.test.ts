import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizeDqiSignMask, type DqiSignMaskRequest } from '../src/research/dqi-sign-mask.js';
const r: DqiSignMaskRequest = {
  qubits: 2,
  labels: ['00', '10', '01', '11'].map((label) => ({ label, diagonalEnergy: 0 })),
  polynomial: [1],
  couplings: [
    { left: 0, right: 1, energy: 3 },
    { left: 2, right: 3, energy: -3 },
    { left: 0, right: 2, energy: 1 },
  ],
  maxExactWalshWork: 1000,
};
const value = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
test('group cancellation occurs before signs, preserving fixed trial probabilities', () => {
  const a = optimizeDqiSignMask(r);
  assert.equal(a.nonzeroXorGroups, 1);
  assert.equal(value(a.groupL1), 0.5);
  assert.equal(value(a.exactMinimumRelativeEnergy!), -0.5);
  assert.equal(a.verdict, 'gain-witnessed');
  const b = optimizeDqiSignMask({ ...r, couplings: r.couplings.slice(0, 2) });
  assert.equal(b.nonzeroXorGroups, 0);
  assert.equal(b.verdict, 'strict-gain-excluded');
});
test('48 seeded exact low-rank Walsh sign optima match independent complete masks', () => {
  for (let i = 0; i < 48; i++) {
    const q = {
      ...r,
      qubits: 3,
      labels: Array.from({ length: 8 }, (_, j) => ({
        label: j.toString(2).padStart(3, '0'),
        diagonalEnergy: ((i + j) % 5) - 2,
      })),
      polynomial: [1, 1],
      couplings: Array.from({ length: 8 }, (_, x) =>
        Array.from({ length: 7 - x }, (_, y) => ({
          left: x,
          right: x + y + 1,
          energy: ((i * 7 + x * 3 + y) % 9) - 4,
        })),
      ).flat(),
    };
    const a = optimizeDqiSignMask(q);
    const f = q.labels.map((x) => 1 + x.diagonalEnergy),
      norm = f.reduce((v, x) => v + x * x, 0);
    const diag = q.labels.reduce((v, x, j) => v + x.diagonalEnergy * f[j]! * f[j]!, 0);
    const energy = (s: number) =>
      (diag +
        q.couplings.reduce(
          (v, e) =>
            v +
            2 *
              e.energy *
              f[e.left]! *
              f[e.right]! *
              (((s & (e.left ^ e.right)).toString(2).split('1').length - 1) % 2 === 0 ? 1 : -1),
          0,
        )) /
      norm;
    assert.ok(
      Math.abs(
        value(a.selectedAbsoluteEnergy) -
          Math.min(...Array.from({ length: 8 }, (_, s) => energy(s))),
      ) < 1e-12,
    );
    assert.ok(value(a.conditionalRelativeEnergy) <= value(a.analyticUpperRelativeEnergy) + 1e-12);
  }
});
test('rank reduction is independent of label width and bounded nonexact fallback remains a witness', () => {
  const w = {
    ...r,
    qubits: 64,
    labels: r.labels.map((x) => ({ ...x, label: x.label + '0'.repeat(62) })),
  };
  const a = optimizeDqiSignMask(w);
  assert.equal(a.characterRank, 1);
  assert.equal(value(a.exactMinimumRelativeEnergy!), -0.5);
  const b = optimizeDqiSignMask({ ...w, maxExactWalshWork: 1 });
  assert.equal(b.exactMinimumRelativeEnergy, null);
  assert.equal(b.verdict, 'gain-witnessed');
});
