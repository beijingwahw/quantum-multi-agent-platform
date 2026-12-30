import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectPrimeCssProgramRisk,
  type PrimeCssProgramRiskSelectionRequest,
} from '../src/research/prime-css-program-risk-selection.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-program-selection',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssProgramRiskSelectionRequest = {
  blocks: [{ id: 'a', code }],
  expectedLogicalImages: [
    [0, 2],
    [1, 0],
  ],
  candidates: [
    {
      id: 'direct-inverse',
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
      id: 'three-forward',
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
    {
      id: 'wrong-image',
      operations: [
        {
          id: 'h',
          cycle: 0,
          kind: 'local',
          blockId: 'a',
          sitePrograms: signs.map((s) => [s === 1 ? 'F' : 'Finv']),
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
};
test('verified logically equivalent qutrit program variants select smaller actual declared gate-fault risk', () => {
  const e = selectPrimeCssProgramRisk(r);
  assert.equal(e.status, 'certified-finite-selection');
  assert.equal(e.certificate?.selected?.id, 'direct-inverse');
  assert.equal(e.certificate?.selected?.physicalGateCount, 7);
  assert.deepEqual(e.certificate?.evaluated[2], {
    id: 'wrong-image',
    reason: 'logical-image-mismatch',
  });
  assert.equal(
    selectPrimeCssProgramRisk({ ...r, dependence: 'marginal-only' }).certificate?.selected?.id,
    'direct-inverse',
  );
  assert.equal(
    selectPrimeCssProgramRisk({ ...r, maximumFailureUpper: f(0, 1) }).status,
    'no-admitted-declared-program',
  );
});
