import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyLogicalNoiseGate,
  type CertifiedLogicalNoiseGateRequest,
} from '../src/research/certified-logical-noise-gate.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const r: CertifiedLogicalNoiseGateRequest = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  physicalUnitary: flip(4, 2),
  intendedLogicalUnitary: flip(2, 1),
  postGateNoise: [
    { id: 'I', matrix: flip(4, 0), weight: f(3, 4) },
    { id: 'ancilla-X', matrix: flip(4, 1), weight: f(1, 4) },
  ],
  maxRationalBits: 256,
  maxWork: 100000,
};
test('declared trace-preserving ancilla flip noise is exactly recovered after logical X', () => {
  const e = certifyLogicalNoiseGate(r);
  assert.equal(e.status, 'exact-intended-logical-channel-certified');
  assert.deepEqual(e.noise?.logicalNormalization, f(1));
  if (e.status === 'exact-intended-logical-channel-certified')
    assert.equal(e.composition.logicalClifford, true);
});
test('non-TP noise and valid but logical-changing noise are independently rejected', () => {
  assert.equal(
    certifyLogicalNoiseGate({
      ...r,
      postGateNoise: [{ ...r.postGateNoise[0]!, weight: f(1) }, r.postGateNoise[1]!],
    }).status,
    'noise-not-trace-preserving',
  );
  assert.equal(
    certifyLogicalNoiseGate({
      ...r,
      postGateNoise: [r.postGateNoise[0]!, { ...r.postGateNoise[1]!, matrix: flip(4, 2) }],
    }).status,
    'noise-recovery-not-certified',
  );
  assert.equal(
    certifyLogicalNoiseGate({ ...r, physicalUnitary: flip(4, 1) }).status,
    'intended-logical-gate-not-certified',
  );
});
