import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteDecoderContraction } from '../src/research/css-finite-decoder-contraction.js';
import { verifyCssFiniteDecoderContraction } from '../src/research/css-finite-decoder-contraction-replay.js';
const r = {
  qubits: 3,
  checkRows: ['110', '011'],
  stabilizerRows: [],
  errorScale: 1,
  syndromeFaultScale: 1,
  theta: { numerator: 0, denominator: 1 },
  gamma: { numerator: 2, denominator: 1 },
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '11', correction: '010' },
    { syndrome: '01', correction: '001' },
  ],
  maxCensusStates: 100,
  maxPairWork: 1000,
};
test('independent explicit stabilizer-group orbit replay validates both contraction and concrete violation', () => {
  const p = certifyCssFiniteDecoderContraction(r);
  assert.equal(verifyCssFiniteDecoderContraction(r, p, 1000).status, 'verified-contraction');
  assert.equal(
    verifyCssFiniteDecoderContraction(r, p, 1).status,
    'contraction-replay-work-exhausted',
  );
  const bad = { ...r, gamma: { numerator: 1, denominator: 1 } },
    q = certifyCssFiniteDecoderContraction(bad);
  assert.equal(verifyCssFiniteDecoderContraction(bad, q, 1000).status, 'verified-violation');
  const forged = structuredClone(q);
  if (forged.certificate === null || forged.certificate.firstViolation === null)
    throw new Error('missing fixture');
  forged.certificate.firstViolation.residualReducedWeight = 0;
  assert.equal(verifyCssFiniteDecoderContraction(bad, forged, 1000).status, 'proof-mismatch');
  const quotient = {
    ...r,
    checkRows: ['110'],
    stabilizerRows: ['001'],
    decoder: [
      { syndrome: '0', correction: '000' },
      { syndrome: '1', correction: '100' },
    ],
  };
  assert.equal(
    verifyCssFiniteDecoderContraction(quotient, certifyCssFiniteDecoderContraction(quotient), 1000)
      .status,
    'verified-violation',
  );
});
