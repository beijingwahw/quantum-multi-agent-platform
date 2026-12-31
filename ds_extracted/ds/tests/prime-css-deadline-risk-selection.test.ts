import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectPrimeCssDeadlineRisk,
  type PrimeCssDeadlineRiskSelectionRequest,
} from '../src/research/prime-css-deadline-risk-selection.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-deadline-risk',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssDeadlineRiskSelectionRequest = {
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
  maximumFailureUpper: f(1, 5),
  maximumOccupiedLayers: 3,
  maxRationalBits: 1024,
  maxLookupErrorsPerBlock: 1000,
  maximumParallelGates: 3,
  maximumActiveQudits: 3,
  maximumScheduledSublayers: 5,
  maxOutputLayers: 100,
  maxPackingWork: 10000,
};
test('finite verified Clifford program admission uses exact physical capacity deadline in addition to gate-fault risk', () => {
  const e = selectPrimeCssDeadlineRisk(r);
  assert.equal(e.status, 'certified-finite-selection');
  assert.equal(e.certificate?.selected?.id, 'direct');
  assert.equal(e.certificate?.selected?.scheduledSublayers, 3);
  assert.deepEqual(e.certificate?.evaluated[1], {
    id: 'three',
    reason: 'scheduled-deadline-refused',
  });
  assert.equal(e.certificate?.idleNoiseIncluded, false);
  assert.equal(
    selectPrimeCssDeadlineRisk({ ...r, maximumScheduledSublayers: 2 }).status,
    'no-admitted-declared-program',
  );
  assert.equal(
    selectPrimeCssDeadlineRisk({ ...r, maxPackingWork: 1 }).status,
    'capacity-proof-withheld',
  );
});
