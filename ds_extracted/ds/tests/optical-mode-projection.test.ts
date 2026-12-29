import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateOpticalModeProjection,
  type OpticalModeProjectionRequest,
} from '../src/research/optical-mode-projection.js';
import { evaluateCollectedPhotonBellFromLocalAmplitudes } from '../src/research/shared-photon-bell-amplitudes.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
const cells = Array.from({ length: 4 }, (_, i) => ({
  id: `x${i}`,
  written: c(1, 0, 2),
  collectedMode: c(1, 0, 2),
  localReturn0: c(i % 2 ? -1 : 1),
  localReturn1: c(i % 2 ? -1 : 1),
}));
const req: OpticalModeProjectionRequest = { contextId: 'common-mode', cells, maxIntegerBits: 256 };
const mask = {
  phaseByCell: cells.map((x, i) => ({ cellId: x.id, phase: c(i % 2 ? -1 : 1) })),
  survivalAmplitude: c(3, 0, 4),
  additionalDurationPicoseconds: 300000,
};
test('coherent dephasing redistributes mode without return loss; common phase recovers overlap but not scattering', () => {
  const bare = evaluateOpticalModeProjection(req),
    corrected = evaluateOpticalModeProjection({ ...req, compensation: mask });
  assert.deepEqual(bare.collectionProbability, f('0', '1'));
  assert.deepEqual(bare.branch0.localReturnProbability, f('1', '1'));
  assert.deepEqual(bare.branch0.orthogonalModeProbability, f('1', '1'));
  assert.deepEqual(corrected.collectionProbability, f('9', '16'));
  assert.deepEqual(corrected.branch0.irreversibleCompensationLoss, f('7', '16'));
  assert.deepEqual(corrected.branch0.orthogonalModeProbability, f('0', '1'));
  assert.deepEqual(corrected.branch0.collectedAmplitude, {
    realNumerator: '3',
    imaginaryNumerator: '0',
    denominator: '4',
  });
  assert.equal(corrected.additionalDurationPicoseconds, 300000);
  const node = {
    emptyReturnB0: c(-1),
    collectedT0: corrected.branch0.collectedAmplitude,
    collectedT1: corrected.branch1.collectedAmplitude,
  };
  const bell = evaluateCollectedPhotonBellFromLocalAmplitudes({
    contextId: 'linked',
    nodeA: node,
    nodeB: node,
    residualCoherence: c(1),
    maxIntegerBits: 256,
  });
  assert.deepEqual(bell.acceptedPerSharedPhoton, corrected.collectionProbability);
  assert.deepEqual(bell.weightedConditionalBellFidelity, f('1', '1'));
});
test('orthogonal branch vectors cannot both be perfectly brought into one output mode by a common phase mask', () => {
  const p = { ...req, cells: cells.map((cel) => ({ ...cel, localReturn0: c(1) })) };
  const identity = evaluateOpticalModeProjection(p),
    shift = evaluateOpticalModeProjection({
      ...p,
      compensation: { ...mask, survivalAmplitude: c(1) },
    });
  for (const x of [identity, shift]) {
    assert.deepEqual(x.collectionProbability, f('1', '2'));
    assert.deepEqual(x.commonMaskOrthogonalBranchBound, f('1', '2'));
  }
  assert.deepEqual(identity.branch0.collectedProbability, f('1', '1'));
  assert.deepEqual(shift.branch1.collectedProbability, f('1', '1'));
});
test('mask cell identity, exact unit modulus, write/read normalization, and local contraction are enforced', () => {
  assert.throws(
    () =>
      evaluateOpticalModeProjection({
        ...req,
        compensation: {
          ...mask,
          phaseByCell: cells.map((x) => ({ cellId: x.id, phase: c(1, 1) })),
        },
      }),
    /unit modulus/,
  );
  assert.throws(
    () =>
      evaluateOpticalModeProjection({
        ...req,
        compensation: { ...mask, phaseByCell: cells.map(() => ({ cellId: 'x0', phase: c(1) })) },
      }),
    /duplicate/,
  );
  assert.throws(
    () =>
      evaluateOpticalModeProjection({ ...req, cells: cells.map((x) => ({ ...x, written: c(1) })) }),
    /contraction/,
  );
  assert.throws(
    () =>
      evaluateOpticalModeProjection({
        ...req,
        cells: cells.map((x) => ({ ...x, localReturn0: c(2) })),
      }),
    /contraction/,
  );
  const permuted = evaluateOpticalModeProjection({
    ...req,
    cells: [...cells].reverse(),
    compensation: { ...mask, phaseByCell: [...mask.phaseByCell].reverse() },
  });
  assert.deepEqual(permuted, evaluateOpticalModeProjection({ ...req, compensation: mask }));
});
