import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQutritCssEncodedMagicInjection } from '../src/research/qutrit-css-encoded-magic-injection.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'encoded-qutrit-magic',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('actual encoded qutrit CSS SUM and every ideal injection branch correction carry verified physical gate ledgers', () => {
  const r = {
    dataCode: code,
    resourceCode: code,
    dataPhaseSitePowers: signs,
    resourcePhaseExponents: [0, 1, 8],
    targetPhaseExponents: [0, 8, 1],
  };
  const e = certifyQutritCssEncodedMagicInjection(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.equal(e.certificate.physicalSumPairs, 7);
  assert.equal(e.certificate.uniqueLogicalOutcomes, 3);
  assert.deepEqual(
    e.certificate.branchLedgers.map((b) => b.physicalRecoveryGateCount),
    [0, 14, 14],
  );
  assert.equal(e.certificate.idealLogicalMeasurementRequired, true);
  assert.equal(
    certifyQutritCssEncodedMagicInjection({ ...r, dataPhaseSitePowers: Array<number>(7).fill(1) })
      .status,
    'encoded-phase-recovery-withheld',
  );
});
