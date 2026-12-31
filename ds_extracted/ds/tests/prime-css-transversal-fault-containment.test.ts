import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssTransversalFaultContainment,
  type PrimeCssTransversalFaultContainmentRequest,
} from '../src/research/prime-css-transversal-fault-containment.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-fault-containment',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssTransversalFaultContainmentRequest = {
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
test('transversal site-index invariant plus exact endpoint lookup certifies all single-location Weyl choices in restricted program', () => {
  const e = certifyPrimeCssTransversalFaultContainment(r);
  assert.equal(e.status, 'certified-structural-single-location-containment');
  assert.equal(e.certificate?.classifiedSingleLocationWeylFaultChoices, '616');
  assert.equal(e.certificate?.maximumAffectedSitesPerCodeBlock, 1);
  assert.equal(e.certificate?.idealFinalCorrectionRequired, true);
  assert.equal(e.certificate?.fullFaultToleranceClaimAllowed, false);
  assert.equal(
    certifyPrimeCssTransversalFaultContainment({ ...r, maxLookupErrorsPerBlock: 56 }).status,
    'endpoint-lookup-withheld',
  );
});
