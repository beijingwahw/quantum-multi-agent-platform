import test from 'node:test';
import assert from 'node:assert/strict';
import { validateQubitRoutingCertificate } from '../src/research/compiler-ablation.js';

const valid = {
  mapping: [
    { logical: 'q0', physical: 'p0' },
    { logical: 'q1', physical: 'p1' },
    { logical: 'q2', physical: 'p2' },
  ],
  couplingEdges: [
    ['p0', 'p1'],
    ['p1', 'p2'],
  ] as const,
  operations: [
    { logicalA: 'q0', logicalB: 'q1', physicalA: 'p0', physicalB: 'p1' },
    { logicalA: 'q1', logicalB: 'q2', physicalA: 'p1', physicalB: 'p2' },
  ],
} as const;

test('accepts an injective mapping whose routed operations follow topology', () => {
  assert.deepEqual(validateQubitRoutingCertificate(valid), {
    valid: true,
    reasons: [],
    invalidOperationIndices: [],
  });
});

test('rejects operations whose mapping or coupling edge is invalid', () => {
  const result = validateQubitRoutingCertificate({
    ...valid,
    operations: [
      ...valid.operations,
      { logicalA: 'q0', logicalB: 'q2', physicalA: 'p0', physicalB: 'p2' },
    ],
  });
  assert.equal(result.valid, false);
  assert.deepEqual(result.invalidOperationIndices, [2]);
  assert.deepEqual(result.reasons, ['unroutable-two-qubit-operation']);
});

test('rejects mapping aliases and malformed coupling edges', () => {
  const result = validateQubitRoutingCertificate({
    ...valid,
    mapping: [...valid.mapping, { logical: 'q3', physical: 'p2' }],
    couplingEdges: [...valid.couplingEdges, ['p2', 'p2']],
  });
  assert.equal(result.valid, false);
  assert.deepEqual(result.reasons, ['physical-qubit-alias', 'invalid-coupling-edge']);
});

test('distinct coupling tuples cannot alias through embedded separators', () => {
  const result = validateQubitRoutingCertificate({
    mapping: [
      { logical: 'left', physical: 'a\0b' },
      { logical: 'right', physical: 'c' },
    ],
    couplingEdges: [['a', 'b\0c']],
    operations: [{ logicalA: 'left', logicalB: 'right', physicalA: 'a\0b', physicalB: 'c' }],
  });
  assert.equal(result.valid, false);
  assert.deepEqual(result.invalidOperationIndices, [0]);
});

test('routing evidence rejects non-string or whitespace labels at runtime', () => {
  const malformed = {
    mapping: [{ logical: 'q', physical: 123 }],
    couplingEdges: [['a', ' ']],
    operations: [],
  } as unknown as Parameters<typeof validateQubitRoutingCertificate>[0];
  const result = validateQubitRoutingCertificate(malformed);
  assert.equal(result.valid, false);
  assert.ok(result.reasons.includes('mapping-empty-label'));
  assert.ok(result.reasons.includes('invalid-coupling-edge'));
});
