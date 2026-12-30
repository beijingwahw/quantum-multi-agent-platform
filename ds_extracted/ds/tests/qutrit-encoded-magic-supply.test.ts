import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectQutritEncodedMagicSupply,
  type QutritEncodedMagicSupplyRequest,
} from '../src/research/qutrit-encoded-magic-supply.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'encoded-qutrit-magic-supply',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: QutritEncodedMagicSupplyRequest = {
  contextId: 'typed-qutrit-supply',
  injection: {
    dataCode: code,
    resourceCode: code,
    dataPhaseSitePowers: signs,
    resourcePhaseExponents: [0, 1, 8],
    targetPhaseExponents: [0, 8, 1],
  },
  factoryResourceCode: code,
  factoryPhaseExponents: [2, 3, 1],
  physicalQutritsPerFactory: 10,
  firstReleaseTick: 0,
  periodTicks: 3,
  bufferCapacity: 0,
  initialStored: 0,
  maximumFactories: 4,
  demands: ['a', 'b', 'c'].map((id) => ({ id, releaseTick: 0, deadlineTick: 0 })),
};
test('typed exact encoded qutrit magic injection demand selects minimal periodic ideal factory count', () => {
  const e = selectQutritEncodedMagicSupply(r);
  assert.equal(e.status, 'minimum-feasible-cohort');
  assert.equal(e.certificate?.selected?.factories, 3);
  assert.equal(e.certificate?.selected?.factoryPhysicalQutrits, '30');
  assert.equal(e.certificate?.selected?.consumedStates, '3');
  assert.equal(e.certificate?.smaller?.eligible, false);
  assert.equal(
    selectQutritEncodedMagicSupply({ ...r, factoryPhaseExponents: [0, 0, 0] }).status,
    'resource-type-mismatch',
  );
  assert.equal(
    selectQutritEncodedMagicSupply({ ...r, maximumFactories: 2 }).status,
    'no-feasible-cohort-within-cap',
  );
});
