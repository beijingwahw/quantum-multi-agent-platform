import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyGaussianHierarchyNormalForm,
  testGaussianHierarchyCompatibility,
} from '../src/research/gaussian-hierarchy.js';
import type { GaussianHierarchyNormalForm } from '../src/research/gaussian-hierarchy.js';
const identity = (d: number) => ({
  destinationBySource: Array.from({ length: d }, (_, i) => i),
  signBySource: new Array<number>(d).fill(1),
});
const form = (angles: number[], p: number): GaussianHierarchyNormalForm => ({
  modes: angles.length,
  angleDenominatorPower: p,
  angleNumerators: angles,
  left: identity(2 * angles.length),
  right: identity(2 * angles.length),
});
test('dyadic normal form minimal hierarchy and level-three T bound; parity is determinant identity', () => {
  const r = certifyGaussianHierarchyNormalForm(form([1, 2, 3], 2));
  assert.equal(r.minimumHierarchyLevel, 3);
  assert.equal(r.tCountUpperLevel3, 2);
  assert.equal(r.tDepthUpperLevel3, 1);
  assert.equal(r.parityPreserving, true);
  assert.equal(r.particlePreserving, true);
  assert.equal(certifyGaussianHierarchyNormalForm(form([2, 4], 2)).minimumHierarchyLevel, 2);
  assert.equal(certifyGaussianHierarchyNormalForm(form([4, 0], 2)).minimumHierarchyLevel, 1);
  assert.equal(certifyGaussianHierarchyNormalForm(form([2, 4], 4)).minimumHierarchyLevel, 4);
  const f = form([1], 2);
  const reflected = certifyGaussianHierarchyNormalForm({
    ...f,
    left: { destinationBySource: [0, 1], signBySource: [-1, 1] },
  });
  assert.equal(reflected.parityPreserving, false);
  assert.equal(reflected.particlePreserving, false);
  assert.equal(reflected.minimumHierarchyLevel, 3);
});
test('signed permutations of elementary Clifford blocks retain exact Pauli distinction', () => {
  const f = form([0, 0], 2);
  assert.equal(
    certifyGaussianHierarchyNormalForm({
      ...f,
      left: { destinationBySource: [1, 0, 2, 3], signBySource: [1, 1, 1, 1] },
    }).minimumHierarchyLevel,
    2,
  );
  assert.equal(
    certifyGaussianHierarchyNormalForm({
      ...f,
      left: { destinationBySource: [0, 1, 2, 3], signBySource: [-1, 1, -1, 1] },
    }).minimumHierarchyLevel,
    1,
  );
});
test('30 seeded signed-permutation mixed-angle forms recovered within declared uncertainty and correct level', () => {
  let seed = 109;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  function perm(d: number) {
    const dest = Array.from({ length: d }, (_, i) => i);
    for (let i = d - 1; i > 0; i--) {
      const j = draw(i + 1);
      [dest[i], dest[j]] = [dest[j]!, dest[i]!];
    }
    return { destinationBySource: dest, signBySource: dest.map(() => (draw(2) ? 1 : -1)) };
  }
  for (let i = 0; i < 30; i++) {
    const n = 1 + draw(6),
      p = 1 + draw(4),
      f = {
        ...form(
          Array.from({ length: n }, () => draw(2 ** (p + 1))),
          p,
        ),
        left: perm(2 * n),
        right: perm(2 * n),
      };
    const r = certifyGaussianHierarchyNormalForm(f);
    const m = r.majoranaTransferApprox.map((row) => row.map((v) => v + (draw(2) ? 1 : -1) * 1e-8));
    const checked = testGaussianHierarchyCompatibility({
      modes: n,
      level: p + 1,
      majoranaTransfer: m,
      maxEntryError: 1.1e-8,
    });
    assert.equal(checked.status, 'compatible-with-declared-entrywise-error');
    if (checked.status === 'compatible-with-declared-entrywise-error') {
      assert.equal(checked.certificate.minimumHierarchyLevel, r.minimumHierarchyLevel);
      assert.equal(checked.certificate.parityPreserving, r.parityPreserving);
      assert.equal(checked.certificate.particlePreserving, r.particlePreserving);
      assert.ok(checked.maxObservedEntryDifference < 2e-8);
      assert.equal(checked.candidateProvenWithinDeclaredError, true);
    }
  }
});
test('non-dyadic rotation, dense orthogonal support and unresolved noise give different verdicts', () => {
  const theta = 0.3,
    m = [
      [Math.cos(theta), Math.sin(theta)],
      [-Math.sin(theta), Math.cos(theta)],
    ];
  assert.equal(
    testGaussianHierarchyCompatibility({
      modes: 1,
      level: 3,
      majoranaTransfer: m,
      maxEntryError: 1e-6,
    }).status,
    'excluded-at-declared-level',
  );
  assert.equal(
    testGaussianHierarchyCompatibility({
      modes: 1,
      level: 3,
      majoranaTransfer: m,
      maxEntryError: 1,
    }).status,
    'insufficient-precision',
  );
  const dense = [
    [0.5, 0.5, 0.5, 0.5],
    [0.5, -0.5, 0.5, -0.5],
    [0.5, 0.5, -0.5, -0.5],
    [0.5, -0.5, -0.5, 0.5],
  ];
  assert.equal(
    testGaussianHierarchyCompatibility({
      modes: 2,
      level: 3,
      majoranaTransfer: dense,
      maxEntryError: 1e-6,
    }).status,
    'excluded-at-declared-level',
  );
});

test('zero uncertainty excludes rounded irrational dyadic entries rather than declaring exact membership', () => {
  const r = certifyGaussianHierarchyNormalForm(form([1], 2));
  const bad = testGaussianHierarchyCompatibility({
    modes: 1,
    level: 3,
    majoranaTransfer: r.majoranaTransferApprox,
    maxEntryError: 0,
  });
  assert.equal(bad.status, 'excluded-at-declared-level');
  const ok = testGaussianHierarchyCompatibility({
    modes: 1,
    level: 3,
    majoranaTransfer: r.majoranaTransferApprox,
    maxEntryError: 1e-15,
  });
  assert.equal(ok.status, 'compatible-with-declared-entrywise-error');
  if (ok.status === 'compatible-with-declared-entrywise-error')
    assert.equal(ok.candidateProvenWithinDeclaredError, true);
});

test('symbolic Majorana complex structure detects particle-preserving mode mixing exactly', () => {
  const p = { destinationBySource: [0, 2, 1, 3], signBySource: [1, 1, 1, 1] },
    f = { ...form([1, 1], 3), left: p, right: p };
  assert.equal(certifyGaussianHierarchyNormalForm(f).particlePreserving, true);
  assert.equal(
    certifyGaussianHierarchyNormalForm({ ...f, angleNumerators: [1, 2] }).particlePreserving,
    false,
  );
});

test('level 30 compatibility uses interval binary search rather than enumerating a billion angles', () => {
  const r = certifyGaussianHierarchyNormalForm(form([1, 192837465], 29));
  const check = testGaussianHierarchyCompatibility({
    modes: 2,
    level: 30,
    majoranaTransfer: r.majoranaTransferApprox,
    maxEntryError: 1e-14,
  });
  assert.equal(check.status, 'compatible-with-declared-entrywise-error');
  if (check.status === 'compatible-with-declared-entrywise-error') {
    assert.equal(check.certificate.minimumHierarchyLevel, 30);
    assert.equal(check.candidateProvenWithinDeclaredError, true);
  }
});
