import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectPrimeCssScheduledRisk,
  type PrimeCssScheduledRiskSelectionRequest,
} from '../src/research/prime-css-scheduled-risk-selection.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-scheduled-risk-selection',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssScheduledRiskSelectionRequest = {
  blocks: [{ id: 'a', code }],
  expectedLogicalImages: [
    [0, 2],
    [1, 0],
  ],
  candidates: [
    {
      id: 'direct',
      operations: [
        {
          id: 'h',
          cycle: 0,
          kind: 'local',
          blockId: 'a',
          sitePrograms: signs.map((s) => [s === 1 ? 'Finv' : 'F']),
        },
      ],
    },
    {
      id: 'three',
      operations: [
        {
          id: 'hhh',
          cycle: 0,
          kind: 'local',
          blockId: 'a',
          sitePrograms: signs.map((s) =>
            Array.from({ length: 3 }, () => (s === 1 ? ('F' as const) : ('Finv' as const))),
          ),
        },
      ],
    },
  ],
  dependence: 'independent-location-faults',
  oneQuditGateFaultRateUpper: f(1, 100),
  twoQuditGateFaultRateUpper: f(1, 100),
  idleQuditLayerFaultRateUpper: f(1, 100),
  maximumFailureUpper: f(1, 5),
  maximumOccupiedLayers: 3,
  maxRationalBits: 1024,
  maxLookupErrorsPerBlock: 1000,
  maximumParallelGates: 3,
  maximumActiveQudits: 3,
  maximumScheduledSublayers: 9,
  maxOutputLayers: 100,
  maxPackingWork: 10000,
};
test('actual scheduled gate-plus-idle risk chooses a complete logically equivalent admissible qutrit implementation', () => {
  const e = selectPrimeCssScheduledRisk(r);
  assert.equal(e.status, 'certified-finite-selection');
  assert.equal(e.certificate?.selected?.id, 'direct');
  assert.equal(e.certificate?.selected?.idleQuditLocations, 14);
  assert.equal(e.certificate?.selected?.scheduledSublayers, 3);
  assert.equal(e.certificate?.withinSublayerIdleIncluded, true);
  assert.equal(
    selectPrimeCssScheduledRisk({ ...r, maximumScheduledSublayers: 2 }).status,
    'no-admitted-declared-program',
  );
  assert.equal(
    selectPrimeCssScheduledRisk({ ...r, maxPackingWork: 1 }).status,
    'scheduled-risk-proof-withheld',
  );
});
