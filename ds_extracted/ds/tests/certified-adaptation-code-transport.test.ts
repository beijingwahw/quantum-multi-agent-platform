import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAdaptationCodeTransport,
  type CertifiedAdaptationCodeTransportRequest,
} from '../src/research/certified-adaptation-code-transport.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const swap = Array.from({ length: 16 }, (_, i) =>
  Array.from({ length: 16 }, (_, j) => c(i === (j === 14 ? 1 : j === 1 ? 14 : j) ? 1 : 0)),
);
const r: CertifiedAdaptationCodeTransportRequest = {
  adaptation: {
    originalCode: [basis(8, 0), basis(8, 7)],
    combinedErrors: [
      { id: 'I', family: 'existing', matrix: flip(8, 0) },
      { id: 'X1', family: 'existing', matrix: flip(8, 1) },
      { id: 'X2X3', family: 'new', matrix: flip(8, 6) },
    ],
    ancillaryErrorModels: [{ addedQubits: 1, errors: [{ id: 'I', matrix: flip(2, 0) }] }],
    candidates: [{ id: 'clean', addedQubits: 1, codeVectors: [basis(16, 0), basis(16, 1)] }],
    maxWork: 100000,
    maxRationalBits: 256,
  },
  transports: [{ candidateId: 'clean', preparedAncilla: [c(1), c(0)], physicalUnitary: swap }],
  maxTransportWork: 100000,
  maxTotalWork: 300000,
};
test('selected exact minimum enlarged code has a supplied independent state-preserving transport witness', () => {
  const e = certifyAdaptationCodeTransport(r);
  assert.equal(e.status, 'minimum-declared-adapted-code-and-exact-transport-certified');
  if (e.status !== 'minimum-declared-adapted-code-and-exact-transport-certified')
    throw new Error('Expected selected proof');
  assert.equal(e.selectedCandidateId, 'clean');
  assert.equal(e.addedQubits, 1);
  assert.equal(
    certifyAdaptationCodeTransport({ ...r, transports: [] }).status,
    'selected-code-transport-not-supplied',
  );
  assert.equal(
    certifyAdaptationCodeTransport({
      ...r,
      transports: [{ ...r.transports[0]!, physicalUnitary: flip(16, 0) }],
    }).status,
    'selected-code-transport-not-certified',
  );
});
