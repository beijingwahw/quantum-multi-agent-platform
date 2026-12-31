import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssMarginalFaultRisk,
  type PrimeCssMarginalFaultRiskRequest,
} from '../src/research/prime-css-marginal-fault-risk.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-marginal-risk',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssMarginalFaultRiskRequest = {
  assumption: 'marginal-gate-location-weyl-fault-rates-arbitrary-dependence-ideal-final-correction',
  oneQuditGateFaultRateUpper: f(1, 100),
  twoQuditGateFaultRateUpper: f(1, 100),
  maxRationalBits: 1024,
  maxLookupErrorsPerBlock: 1000,
  program: {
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
      { id: 'sum', kind: 'sum', controlId: 'a', targetId: 'b', cycle: 1 },
    ],
  },
};
test('arbitrary correlated declared gate faults use exact marginal moment and outside-largest union bounds', () => {
  const e = certifyPrimeCssMarginalFaultRisk(r);
  assert.equal(e.status, 'certified');
  assert.deepEqual(e.certificate?.countMomentUpper, f(7, 100));
  assert.deepEqual(e.certificate?.outsideLargestMarginalUnionUpper, f(13, 100));
  assert.deepEqual(e.certificate?.logicalFailureUpper, f(7, 100));
  const empty = certifyPrimeCssMarginalFaultRisk({
    ...r,
    program: { ...r.program, operations: [] },
  });
  assert.deepEqual(empty.certificate?.logicalFailureUpper, f(0, 1));
});
