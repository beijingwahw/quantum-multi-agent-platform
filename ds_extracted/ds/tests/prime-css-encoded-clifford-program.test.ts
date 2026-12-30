import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssEncodedCliffordProgram,
  type PrimeCssEncodedCliffordProgramRequest,
} from '../src/research/prime-css-encoded-clifford-program.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-program',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssEncodedCliffordProgramRequest = {
  blocks: [{ id: 'a', code }],
  operations: [
    {
      id: 'h',
      kind: 'local',
      blockId: 'a',
      cycle: 0,
      sitePrograms: signs.map((s) => [s === 1 ? 'F' : 'Finv']),
    },
    {
      id: 'hinv',
      kind: 'local',
      blockId: 'a',
      cycle: 1,
      sitePrograms: signs.map((s) => [s === 1 ? 'Finv' : 'F']),
    },
  ],
  expectedLogicalImages: [
    [1, 0],
    [0, 1],
  ],
};
test('complete verified encoded Clifford program composes logical maps and counts actual resident resources', () => {
  const e = certifyPrimeCssEncodedCliffordProgram(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.logicalImages, [
    [1, 0],
    [0, 1],
  ]);
  assert.equal(e.certificate.physicalGateCount, 14);
  assert.equal(e.certificate.declaredResidentPhysicalQudits, 7);
  assert.equal(e.certificate.declaredOccupiedLayerDepth, 2);
  const sum = certifyPrimeCssEncodedCliffordProgram({
    blocks: [
      { id: 'a', code },
      { id: 'b', code },
    ],
    operations: [{ id: 'sum', kind: 'sum', controlId: 'a', targetId: 'b', cycle: 0 }],
    expectedLogicalImages: [
      [1, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 2, 1],
    ],
  });
  assert.equal(sum.status, 'certified');
  assert.equal(sum.certificate?.physicalGateCount, 7);
  assert.equal(sum.certificate?.declaredResidentPhysicalQudits, 14);
  assert.throws(
    () =>
      certifyPrimeCssEncodedCliffordProgram({
        ...r,
        operations: [r.operations[0]!, { ...r.operations[1]!, cycle: 0 }],
      }),
    /conflict/,
  );
});
