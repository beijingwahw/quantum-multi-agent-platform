import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeExactSyndromeParityKernel } from '../src/research/exact-syndrome-parity-kernel-optimum.js';
import { verifyExactSyndromeParityKernel } from '../src/research/exact-syndrome-parity-kernel-optimum-replay.js';
import { compileFiniteStabilizerCompressedRecovery } from '../src/research/finite-stabilizer-compressed-recovery-plan.js';
test('Shor code exact syndrome kernel search proves smallest linear parity measurement count', () => {
  const q = compileFiniteStabilizerCompressedRecovery({
    stabilizerGenerators: [
      'ZZIIIIIII',
      'IZZIIIIII',
      'IIIZZIIII',
      'IIIIZZIII',
      'IIIIIIZZI',
      'IIIIIIIZZ',
      'XXXXXXIII',
      'IIIXXXXXX',
    ],
    logicalX: ['ZIIZIIZII'],
    logicalZ: ['XXXIIIIII'],
    correctionRadius: 1,
    maximumEnumeratedErrors: 1000,
    maximumParityRows: 8,
    maximumParityWork: 1000000,
  });
  assert.ok(q.certificate && 'lookup' in q.certificate);
  const r = {
    syndromeBits: 8,
    allowedSyndromes: q.certificate.lookup.map((x) => x.syndrome),
    maximumSearchWork: 10000000,
    maximumReplayWork: 10000000,
  };
  const p = optimizeExactSyndromeParityKernel(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.minimumParityRows, 6);
  assert.equal(
    verifyExactSyndromeParityKernel(r, p).status,
    'verified-exact-syndrome-parity-kernel-optimum',
  );
});
test('simple subspace syndrome menu attains its information lower bound', () => {
  const r = {
      syndromeBits: 4,
      allowedSyndromes: [0, 1, 2, 3],
      maximumSearchWork: 10000,
      maximumReplayWork: 10000,
    },
    p = optimizeExactSyndromeParityKernel(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.minimumParityRows, 2);
  assert.equal(
    verifyExactSyndromeParityKernel(r, p).status,
    'verified-exact-syndrome-parity-kernel-optimum',
  );
  assert.equal(
    optimizeExactSyndromeParityKernel({ ...r, maximumSearchWork: 1 }).status,
    'exact-syndrome-kernel-search-work-withheld',
  );
});
