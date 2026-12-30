import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteDecoderBipartiteLocality } from '../src/research/css-finite-decoder-bipartite-locality.js';
const r = {
  qubits: 3,
  checkRows: ['110', '011'],
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '11', correction: '010' },
    { syndrome: '01', correction: '001' },
  ],
  maxRadius: 1,
  maxWork: 1000,
};
test('complete finite decoder corrections are bounded by actual Tanner-graph distances', () => {
  const p = certifyCssFiniteDecoderBipartiteLocality(r);
  assert.equal(p.status, 'certified-finite-locality');
  assert.equal(p.certificate?.requiredRadius, 1);
  const remote = structuredClone(r);
  remote.decoder[1]!.correction = '001';
  const bad = certifyCssFiniteDecoderBipartiteLocality(remote);
  assert.equal(bad.status, 'locality-violated');
  assert.equal(bad.certificate?.firstViolation?.distance, 3);
  const zero = structuredClone(r);
  zero.decoder[0]!.correction = '100';
  assert.equal(certifyCssFiniteDecoderBipartiteLocality(zero).certificate?.requiredRadius, null);
  assert.equal(
    certifyCssFiniteDecoderBipartiteLocality({ ...r, decoder: r.decoder.slice(1) }).status,
    'decoder-table-incomplete',
  );
});
