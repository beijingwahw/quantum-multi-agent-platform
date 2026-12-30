import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crosscheckPrimeCssCapacityBracket } from '../src/research/prime-css-capacity-bracket-crosscheck.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-bracket-crosscheck',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('complete exact qutrit expanded decoder capacity falls inside independently derived finite weight-two bracket', () => {
  const r = {
    code,
    maxErrors: 2000,
    maxRationalBits: 1024,
    physicalErrorRate: f(1, 100),
    maxStates: 10000,
    maxTransitions: 500000,
    maxMassBits: 1024,
  };
  const e = crosscheckPrimeCssCapacityBracket(r);
  assert.equal(e.status, 'certified-crosscheck');
  assert.equal(e.certificate?.capacity.stateCount, 6561);
  assert.equal(e.certificate?.capacity.weightTwoLookupDigest, e.certificate?.bracket.decoderDigest);
  assert.equal(
    crosscheckPrimeCssCapacityBracket({ ...r, maxStates: 1 }).status,
    'capacity-withheld',
  );
  assert.equal(
    crosscheckPrimeCssCapacityBracket({ ...r, maxErrors: 1 }).status,
    'bracket-withheld',
  );
});
