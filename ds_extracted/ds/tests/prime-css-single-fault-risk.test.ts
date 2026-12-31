import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssSingleFaultRisk,
  type PrimeCssSingleFaultRiskRequest,
} from '../src/research/prime-css-single-fault-risk.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-fault-risk',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssSingleFaultRiskRequest = {
  assumption: 'independent-gate-location-weyl-fault-events-ideal-final-correction',
  oneQuditGateFaultRate: f(1, 100),
  twoQuditGateFaultRate: f(1, 100),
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
test('exact declared independent gate-location two-fault upper bound charges all verified physical locations', () => {
  const e = certifyPrimeCssSingleFaultRisk(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  const u = e.certificate.logicalFailureUpper,
    den = 100n ** 14n,
    expected = den - 99n ** 14n - 14n * 99n ** 13n;
  assert.equal(BigInt(u.numerator) * den, expected * BigInt(u.denominator));
  assert.equal(e.certificate.fullFaultToleranceClaimAllowed, false);
  assert.deepEqual(
    certifyPrimeCssSingleFaultRisk({
      ...r,
      oneQuditGateFaultRate: f(0, 1),
      twoQuditGateFaultRate: f(0, 1),
    }).certificate?.logicalFailureUpper,
    f(0, 1),
  );
  assert.equal(
    certifyPrimeCssSingleFaultRisk({ ...r, maxLookupErrorsPerBlock: 1 }).status,
    'containment-proof-withheld',
  );
});
