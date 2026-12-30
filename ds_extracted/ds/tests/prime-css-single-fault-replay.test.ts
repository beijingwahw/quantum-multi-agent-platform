import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  replayPrimeCssSingleLocationFaults,
  type PrimeCssSingleFaultReplayRequest,
} from '../src/research/prime-css-single-fault-replay.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-actual-fault-replay',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssSingleFaultReplayRequest = {
  maxLookupErrorsPerBlock: 1000,
  maxFaults: 10000,
  maxPropagationWork: 100000,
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
test('actually propagate all 616 declared qutrit single-gate-location faults and correct exact endpoint residuals', () => {
  const e = replayPrimeCssSingleLocationFaults(r);
  assert.equal(e.status, 'certified-complete-replay');
  assert.equal(e.certificate?.faultsReplayed, 616);
  assert.equal(e.certificate?.allResidualSyndromesAndLogicalLabelsZero, true);
  assert.deepEqual(replayPrimeCssSingleLocationFaults(r), e);
  assert.equal(
    replayPrimeCssSingleLocationFaults({ ...r, maxFaults: 615 }).status,
    'fault-population-budget-exhausted',
  );
  assert.equal(
    replayPrimeCssSingleLocationFaults({ ...r, maxPropagationWork: 1 }).status,
    'propagation-work-exhausted',
  );
});
