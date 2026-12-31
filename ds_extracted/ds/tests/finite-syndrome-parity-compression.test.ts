import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compressFiniteSyndromeParities } from '../src/research/finite-syndrome-parity-compression.js';
import { verifyFiniteSyndromeParityCompression } from '../src/research/finite-syndrome-parity-compression-replay.js';
test('explicit finite syndrome menu is injectively compressed and information-bound optimal', () => {
  const r = {
      syndromeBits: 4,
      allowedSyndromes: [0, 1, 2, 3],
      maximumParityRows: 4,
      maximumWork: 10000,
    },
    p = compressFiniteSyndromeParities(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.selectedParityMasks, [1, 2]);
  assert.equal(p.certificate.minimumRowCountEstablished, true);
  assert.equal(
    verifyFiniteSyndromeParityCompression(r, p).status,
    'verified-finite-syndrome-parity-compression',
  );
  const q = compressFiniteSyndromeParities({ ...r, maximumParityRows: 1 });
  assert.ok(q.certificate);
  assert.equal(q.certificate.allDeclaredSyndromesSeparated, false);
  assert.equal(q.certificate.minimumRowCountEstablished, false);
});
test('full four-bit syndrome cube needs four independent parity rows', () => {
  const r = {
      syndromeBits: 4,
      allowedSyndromes: Array.from({ length: 16 }, (_, i) => i),
      maximumParityRows: 4,
      maximumWork: 100000,
    },
    p = compressFiniteSyndromeParities(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedParityMasks.length, 4);
  assert.equal(p.certificate.allDeclaredSyndromesSeparated, true);
  const bad = structuredClone(p);
  bad.certificate.signatures[0]!.signature = 4;
  assert.equal(verifyFiniteSyndromeParityCompression(r, bad).status, 'proof-mismatch');
});
