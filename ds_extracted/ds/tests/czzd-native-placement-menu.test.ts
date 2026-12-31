import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCzzdNativePlacementMenu } from '../src/core/qpu/czzd-native-placement-menu.js';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
import type { CzzdRationalTemplateRequest } from '../src/research/czzd-rational-template.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0);
const template: CzzdRationalTemplateRequest = {
  q1Initial: id4,
  q1FinalZ: id2,
  q1FinalY: id2,
  q2XY: Array.from({ length: 8 }, () => id3),
  q2Final: id4,
  q3XY: Array.from({ length: 5 }, () => id3),
  q3K5: id4,
  q3Y: [id2, id2],
  q3Final: id4,
  couplings: Array.from({ length: 8 }, (_, k) =>
    Array.from({ length: 3 }, (_, j) =>
      (k === 2 && j === 1) || (k === 5 && j === 0) || (k === 6 && j === 0) ? null : id2,
    ),
  ),
  maxRationalBits: 1024,
};
test('complete native placement menu finds disjoint triples instead of a shared resident qubit', () => {
  const circuit = { template, maxTemplateReplayProducts: 20_000 },
    w = evaluateCzzdRationalizedTemplate(circuit);
  if (!w.certificate) throw new Error('missing circuit');
  const compilation = {
      target: {
        circuit,
        exactTarget: w.certificate.matrix,
        precisionBits: 5,
        roundingBits: 8,
        maxRationalizedReplayProducts: 20_000,
      },
      hardwareProfileId: 'declared-synthetic',
      independentParallelZzDeclared: true,
      layers: Array.from({ length: 17 }, (_, i) => ({
        layer: i % 2 === 0 ? `K${i / 2}` : `A${(i + 1) / 2}`,
        durationTicks: 1,
        halfDiamondErrorUpper: { numerator: '0', denominator: '1' },
      })),
      maxDurationTicks: 17,
      maxTotalHalfDiamondError: { numerator: '0', denominator: '1' },
    },
    r = {
      timebaseId: 'ticks',
      jobs: [
        {
          id: 'a',
          placements: [
            {
              id: 'fixed',
              deviceId: 'd',
              physicalQubits: ['0', '1', '2'] as const,
              exclusiveDeviceResources: [],
              compilation,
            },
          ],
        },
        {
          id: 'b',
          placements: [
            {
              id: 'overlap',
              deviceId: 'd',
              physicalQubits: ['2', '3', '4'] as const,
              exclusiveDeviceResources: [],
              compilation,
            },
            {
              id: 'disjoint',
              deviceId: 'd',
              physicalQubits: ['3', '4', '5'] as const,
              exclusiveDeviceResources: [],
              compilation,
            },
          ],
        },
      ],
      maxArtifactVerifications: 1,
      maxPlacementCombinations: 2,
      maxSearchNodesPerCombination: 100,
      maxTotalSearchNodeReservation: 200,
      deadlineTicks: 17,
    };
  const x = selectCzzdNativePlacementMenu(r);
  assert.equal(x.status, 'optimal-declared-placement-menu-deadline-admitted');
  assert.deepEqual(x.certificate?.selected.placementIds, ['fixed', 'disjoint']);
  assert.equal(x.certificate?.selected.schedule.schedule.makespanCycles, 17);
  assert.equal(x.certificate?.lowerBoundTicks, '17');
  assert.equal(x.certificate?.artifactVerifications, 1);
  assert.equal(
    selectCzzdNativePlacementMenu({ ...r, maxPlacementCombinations: 1 }).status,
    'placement-combination-budget-exhausted',
  );
});
