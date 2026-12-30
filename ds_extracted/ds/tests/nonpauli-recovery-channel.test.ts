import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyNonpauliRecoveryChannel } from '../src/research/nonpauli-recovery-channel.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(j === i ? 1 : 0));
const matrix = (n: number, identity: number, flip: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c(i === j ? identity : 0, (i ^ 1) === j ? flip : 0)),
  );
const r = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  errors: [
    { id: 'I', family: 'existing' as const, matrix: matrix(4, 1, 0) },
    { id: 'I+iX', family: 'new' as const, matrix: matrix(4, 1, 1) },
  ],
  maxRationalBits: 256,
  maxWork: 100000,
};
test('weighted exact Kraus representation restores every logical cross-product and closes trace preservation', () => {
  const e = certifyNonpauliRecoveryChannel(r);
  assert.equal(e.status, 'exact-cptp-recovery-certified');
  assert.equal(e.recovery?.tracePreserving, true);
  assert.equal(e.recovery?.exactChoiRank, 2);
  assert.equal(e.recovery?.minimumEnvironmentQubits, 1);
  assert.equal(e.recovery?.weightedKrausTerms.length, 3);
  assert.equal(e.recovery?.correctsDeclaredErrorSpan, true);
  const complement = e.recovery?.weightedKrausTerms[2];
  assert.ok(
    complement?.matrix.every((row) =>
      row.every((v) => v.realNumerator === '0' && v.imaginaryNumerator === '0'),
    ),
  );
});
test('incomplete correctable subspace receives a nonzero complement channel rather than losing arbitrary input trace', () => {
  const e = certifyNonpauliRecoveryChannel({ ...r, errors: [r.errors[0]!] });
  assert.equal(e.status, 'exact-cptp-recovery-certified');
  const complement = e.recovery?.weightedKrausTerms[1];
  assert.deepEqual(
    complement?.matrix.map((row, i) => row[i]?.realNumerator),
    ['0', '1', '0', '1'],
  );
  const logicalX = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => c((i ^ 2) === j ? 1 : 0)),
  );
  assert.equal(
    certifyNonpauliRecoveryChannel({
      ...r,
      errors: [r.errors[0]!, { id: 'logical', family: 'new', matrix: logicalX }],
    }).status,
    'syndrome-span-not-certified',
  );
});

test('full physical identity recovery has Choi rank one and no required environment qubit for this channel', () => {
  const e = certifyNonpauliRecoveryChannel({
    codeVectors: [basis(2, 0), basis(2, 1)],
    errors: [{ id: 'I', family: 'existing', matrix: matrix(2, 1, 0) }],
    maxRationalBits: 256,
    maxWork: 10000,
  });
  assert.equal(e.status, 'exact-cptp-recovery-certified');
  assert.equal(e.recovery?.exactChoiRank, 1);
  assert.equal(e.recovery?.minimumEnvironmentQubits, 0);
});
