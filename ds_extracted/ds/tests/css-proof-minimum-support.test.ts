import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssLowerBoundProof } from '../src/research/css-proof-checker.js';
const h = ['1111000', '1100110', '1010101'];
test('minimal-support pruning preserves exact distance, with explicit kernel-subset replay and negative controls', () => {
  const m = { qubits: 7, checks: h, stabilizers: h, weightCutoff: 2 };
  const p = produceCssLowerBoundProof(m, 10000, { minimumSupportClosure: true });
  assert.equal(p.status, 'proved');
  if (p.status === 'proved') assert.equal(verifyCssLowerBoundProof(m, p.proof).lowerBound, 3);
  assert.equal(
    produceCssLowerBoundProof({ ...m, weightCutoff: 3 }, 10000, { minimumSupportClosure: true })
      .status,
    'witness',
  );
  if (p.status !== 'proved') return;
  assert.throws(
    () =>
      verifyCssLowerBoundProof(m, {
        ...p.proof,
        records: [{ kind: 'proper-kernel-subset', qubits: [0] }],
      }),
    /Invalid proper kernel subset/,
  );
});
test('proper nonempty contained kernel subset closes only nonminimal logical branches', () => {
  // A two-qubit stabilizer is disjoint from a repetition-four logical bit.
  // The small stabilizer supplies a proper kernel subset in oversized branches.
  const m = {
    qubits: 6,
    checks: ['110000', '001100', '000110', '000011'],
    stabilizers: ['110000'],
    weightCutoff: 3,
  };
  const p = produceCssLowerBoundProof(m, 1000, { minimumSupportClosure: true });
  assert.equal(p.status, 'proved');
  if (p.status !== 'proved') return;
  assert.equal(verifyCssLowerBoundProof(m, p.proof).lowerBound, 4);
  const at = p.proof.records.findIndex((r) => r.kind === 'proper-kernel-subset');
  assert.ok(at >= 0);
  const tampered = [...p.proof.records];
  tampered[at] = { kind: 'proper-kernel-subset', qubits: [0, 2] };
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...p.proof, records: tampered }),
    /Invalid proper kernel subset/,
  );
  const w = produceCssLowerBoundProof({ ...m, weightCutoff: 4 }, 1000, {
    minimumSupportClosure: true,
  });
  assert.equal(w.status, 'witness');
});
