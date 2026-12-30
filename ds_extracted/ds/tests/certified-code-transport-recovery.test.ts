import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCodeTransportRecovery,
  type CertifiedCodeTransportRecoveryRequest,
} from '../src/research/certified-code-transport-recovery.js';
const c = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const identity = (n: number) => Array.from({ length: n }, (_, i) => basis(n, i));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const cnot = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => c(i === (j >= 2 ? j ^ 1 : j) ? 1 : 0)),
);
const f = (n: number, d: number) => ({ numerator: n, denominator: d });
const r: CertifiedCodeTransportRecoveryRequest = {
  transport: {
    sourceCode: identity(2),
    targetCode: [basis(4, 0), basis(4, 3)],
    preparedAncilla: [c(1), c(0)],
    physicalUnitary: cnot,
    intendedLogicalUnitary: identity(2),
    maxRationalBits: 256,
    maxWork: 10000,
  },
  postTransportNoise: [
    { id: 'I', matrix: identity(4), weight: f(3, 4) },
    { id: 'X', matrix: flip(4, 1), weight: f(1, 4) },
  ],
  maxRecoveryWork: 100000,
  maxTotalWork: 200000,
};
test('declared enlarged code switch and independently recoverable post-switch noise compose the intended logical channel', () => {
  const e = certifyCodeTransportRecovery(r);
  assert.equal(e.status, 'exact-code-transport-and-post-switch-recovery-certified');
  if (e.status !== 'exact-code-transport-and-post-switch-recovery-certified')
    throw new Error('Expected exact switch');
  assert.deepEqual(e.logicalResources, {
    addedRegisterQubits: 1,
    constructedRecoveryEnvironmentQubits: 1,
  });
  assert.equal(
    certifyCodeTransportRecovery({
      ...r,
      postTransportNoise: [
        r.postTransportNoise[0]!,
        { ...r.postTransportNoise[1]!, matrix: flip(4, 3) },
      ],
    }).status,
    'target-noise-recovery-not-certified',
  );
  assert.equal(
    certifyCodeTransportRecovery({
      ...r,
      transport: { ...r.transport, physicalUnitary: identity(4) },
    }).status,
    'code-transport-not-certified',
  );
  assert.equal(
    certifyCodeTransportRecovery({ ...r, maxTotalWork: 1 }).status,
    'work-budget-exhausted',
  );
});
