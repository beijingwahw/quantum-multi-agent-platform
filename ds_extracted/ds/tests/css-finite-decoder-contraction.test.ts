import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteDecoderContraction } from '../src/research/css-finite-decoder-contraction.js';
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
test('finite CSS quotient decoder contraction gives exact minimum gamma two and concrete violating witness', () => {
  const p = certifyCssFiniteDecoderContraction(r);
  assert.equal(p.status, 'certified-finite-contraction');
  assert.equal(p.certificate?.zeroFaultContraction, true);
  assert.equal(p.certificate?.minGammaNumerator, '2');
  assert.equal(p.certificate?.minGammaDenominator, '1');
  assert.equal(p.certificate?.pairs, 12);
  const bad = certifyCssFiniteDecoderContraction({ ...r, gamma: { numerator: 1, denominator: 1 } });
  assert.equal(bad.status, 'contraction-violated');
  assert.equal(bad.certificate?.firstViolation?.residualReducedWeight, 2);
  assert.equal(
    certifyCssFiniteDecoderContraction({ ...r, decoder: r.decoder.slice(0, 3) }).status,
    'decoder-table-incomplete',
  );
  assert.equal(
    certifyCssFiniteDecoderContraction({ ...r, maxPairWork: 1 }).status,
    'contraction-pair-budget-exhausted',
  );
});
test('same syndrome does not erase distinct logical cosets in stabilizer-modulo contraction', () => {
  const p = certifyCssFiniteDecoderContraction({
    ...r,
    checkRows: ['110'],
    stabilizerRows: ['001'],
    decoder: [
      { syndrome: '0', correction: '000' },
      { syndrome: '1', correction: '100' },
    ],
  });
  assert.equal(p.status, 'contraction-violated');
  assert.equal(p.certificate?.quotientClasses, 4);
  assert.equal(p.certificate?.zeroFaultContraction, false);
});
