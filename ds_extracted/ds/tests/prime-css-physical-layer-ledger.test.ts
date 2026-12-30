import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compilePrimeCssPhysicalLayers } from '../src/research/prime-css-physical-layer-ledger.js';
import type { PrimeCssEncodedCliffordProgramRequest } from '../src/research/prime-css-encoded-clifford-program.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-physical-ledger',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssEncodedCliffordProgramRequest = {
  blocks: [
    { id: 'a', code },
    { id: 'b', code },
  ],
  operations: [
    {
      id: 'h',
      kind: 'local',
      blockId: 'a',
      cycle: 0,
      sitePrograms: signs.map((s) => [s === 1 ? 'F' : 'Finv']),
    },
    {
      id: 's',
      kind: 'local',
      blockId: 'b',
      cycle: 0,
      sitePrograms: signs.map((s) => [s === 1 ? 'P' : 'Pinv']),
    },
    { id: 'sum', kind: 'sum', controlId: 'a', targetId: 'b', cycle: 1 },
  ],
};
test('actual physical expansion reconciles parallel local and paired transversal gate counts and active-site ledger', () => {
  const e = compilePrimeCssPhysicalLayers(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.equal(e.certificate.physicalGateCount, 21);
  assert.equal(e.certificate.declaredPhysicalLayers, 2);
  assert.equal(e.certificate.peakActiveQudits, 14);
  assert.equal(e.certificate.activeQuditLayers, 28);
  assert.deepEqual(
    e.certificate.layers.map((x) => x.gates.length),
    [14, 7],
  );
  assert.equal(e.certificate.layers[1]?.gates[0]?.operands.length, 2);
});
