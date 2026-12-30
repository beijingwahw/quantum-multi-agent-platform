import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactCliffordTComposite,
  type ExactCliffordTCompositeRequest,
} from '../src/research/exact-clifford-t-composite.js';
const r = { logicalQubits: 1, maxRationalBits: 256, maxWork: 100000 };
const run = (gates: Array<ExactCliffordTCompositeRequest['operations'][number]['gate']>) =>
  certifyExactCliffordTComposite({
    ...r,
    operations: gates.map((gate, i) => ({ id: String(i), gate, qubits: [0] })),
  });
test('exact isolated T is algebraic, while T squared and inverse cancellation have rational composites', () => {
  const t = run(['t']);
  assert.equal(t.status, 'exact-unitary-composite');
  assert.equal(t.certificate?.rationalRepresentative, null);
  assert.deepEqual(t.certificate?.algebraicMatrix[1]?.[1]?.real.sqrt2, {
    numerator: '1',
    denominator: '2',
  });
  const tt = run(['t', 't']);
  assert.equal(tt.certificate?.globalRootPhasePower, 0);
  assert.deepEqual(tt.certificate?.rationalRepresentative?.[1]?.[1], {
    realNumerator: '0',
    imaginaryNumerator: '1',
    denominator: '1',
  });
  const id = run(['t', 'tdg']);
  assert.deepEqual(id.certificate?.rationalRepresentative?.[1]?.[1], {
    realNumerator: '1',
    imaginaryNumerator: '0',
    denominator: '1',
  });
});
test('Hadamard admits exact projective Gaussian-rational representative and CCZ correct logical bit ordering', () => {
  const H = run(['h']);
  assert.equal(H.certificate?.globalRootPhasePower, 1);
  assert.deepEqual(H.certificate?.rationalRepresentative?.[0]?.[0], {
    realNumerator: '1',
    imaginaryNumerator: '1',
    denominator: '2',
  });
  const ccz = certifyExactCliffordTComposite({
    ...r,
    logicalQubits: 3,
    operations: [{ id: 'ccz', gate: 'ccz', qubits: [0, 2, 1] }],
  });
  assert.equal(ccz.certificate?.cczCount, 1);
  assert.deepEqual(ccz.certificate?.rationalRepresentative?.[7]?.[7], {
    realNumerator: '-1',
    imaginaryNumerator: '0',
    denominator: '1',
  });
  assert.throws(
    () =>
      certifyExactCliffordTComposite({
        ...r,
        operations: [{ id: 'bad', gate: 'cx', qubits: [0, 0] }],
      }),
    /gate/,
  );
});
