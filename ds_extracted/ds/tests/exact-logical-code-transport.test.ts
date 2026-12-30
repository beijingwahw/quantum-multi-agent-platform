import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactLogicalCodeTransport,
  type ExactLogicalCodeTransportRequest,
} from '../src/research/exact-logical-code-transport.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const identity = (n: number) => Array.from({ length: n }, (_, i) => basis(n, i));
const cnot = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => c(i === (j >= 2 ? j ^ 1 : j) ? 1 : 0)),
);
const r: ExactLogicalCodeTransportRequest = {
  sourceCode: identity(2),
  targetCode: [basis(4, 0), basis(4, 3)],
  preparedAncilla: [c(1), c(0)],
  physicalUnitary: cnot,
  intendedLogicalUnitary: identity(2),
  maxRationalBits: 256,
  maxWork: 10000,
};
test('declared CNOT transports a logical qubit into a larger exact code with no leakage or logical drift', () => {
  const e = certifyExactLogicalCodeTransport(r);
  assert.equal(e.status, 'exact-intended-logical-code-transport');
  if (e.status !== 'exact-intended-logical-code-transport')
    throw new Error('Expected exact transport');
  assert.equal(e.certificate.addedRegisterQubits, 1);
  assert.deepEqual(e.certificate.leakSquaredNorms, [
    { numerator: '0', denominator: '1' },
    { numerator: '0', denominator: '1' },
  ]);
  assert.equal(
    certifyExactLogicalCodeTransport({ ...r, physicalUnitary: identity(4) }).status,
    'transport-leaks-outside-target-code',
  );
  assert.throws(
    () => certifyExactLogicalCodeTransport({ ...r, preparedAncilla: [c(1), c(1)] }),
    /normalized/,
  );
  assert.equal(
    certifyExactLogicalCodeTransport({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});
