import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssScheduledIdleFaultRisk,
  type PrimeCssScheduledIdleFaultRiskRequest,
} from '../src/research/prime-css-scheduled-idle-fault-risk.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-scheduled-idle-risk',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssScheduledIdleFaultRiskRequest = {
  program: {
    blocks: [{ id: 'a', code }],
    operations: [
      {
        id: 'h',
        kind: 'local',
        blockId: 'a',
        cycle: 0,
        sitePrograms: signs.map((s) => [s === 1 ? 'F' : 'Finv']),
      },
    ],
  },
  maximumParallelGates: 3,
  maximumActiveQudits: 3,
  maxOutputLayers: 100,
  maxPackingWork: 10000,
  maxLookupErrorsPerBlock: 1000,
  maxRationalBits: 1024,
  dependence: 'independent-location-faults',
  oneQuditGateFaultRateUpper: f(1, 100),
  twoQuditGateFaultRateUpper: f(1, 100),
  idleQuditLayerFaultRateUpper: f(1, 100),
};
test('actual capacity sublayers charge every inactive resident qutrit and exact independent two-location risk', () => {
  const e = certifyPrimeCssScheduledIdleFaultRisk(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.equal(e.certificate.scheduledSublayers, 3);
  assert.equal(e.certificate.activeQuditLayers, 7);
  assert.equal(e.certificate.idleQuditLocations, 14);
  const u = e.certificate.logicalFailureUpper,
    d = 100n ** 21n,
    n = d - 99n ** 21n - 21n * 99n ** 20n;
  assert.equal(BigInt(u.numerator) * d, n * BigInt(u.denominator));
  const marginal = certifyPrimeCssScheduledIdleFaultRisk({ ...r, dependence: 'marginal-only' });
  assert.deepEqual(marginal.certificate?.logicalFailureUpper, f(21, 200));
  const unpadded = certifyPrimeCssScheduledIdleFaultRisk({
    ...r,
    maximumParallelGates: 7,
    maximumActiveQudits: 7,
  });
  assert.equal(unpadded.certificate?.idleQuditLocations, 0);
});
