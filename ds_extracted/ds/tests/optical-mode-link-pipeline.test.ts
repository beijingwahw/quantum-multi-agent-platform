import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateOpticalModeLinkPipeline,
  type OpticalModeLinkPipelineRequest,
} from '../src/research/optical-mode-link-pipeline.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
const cells = Array.from({ length: 4 }, (_, i) => ({
  id: `x${i}`,
  written: c(1, 0, 2),
  collectedMode: c(1, 0, 2),
  localReturn0: c(i % 2 ? -1 : 1),
  localReturn1: c(i % 2 ? -1 : 1),
}));
const node = {
  mode: {
    contextId: 'mode',
    cells,
    maxIntegerBits: 256,
    compensation: {
      phaseByCell: cells.map((x, i) => ({ cellId: x.id, phase: c(i % 2 ? -1 : 1) })),
      survivalAmplitude: c(3, 0, 4),
      additionalDurationPicoseconds: 300000,
    },
  },
  emptyReturnB0: c(-1),
  baseCycle: {
    opticalSequencePicoseconds: 500000,
    communicationHoldPicoseconds: 10000000,
    communicationAtoms: 2,
  },
};
const request: OpticalModeLinkPipelineRequest = {
  contextId: 'pipeline',
  nodeA: node,
  nodeB: node,
  residualCoherence: c(1),
  sourceProbability: p(1),
  inputTransmission: p(1),
  outputTransmission: p(1),
  conversionEfficiency: p(1),
  detectorEfficiency: p(1),
  falseHeraldProbability: p(0),
  falseHeraldBellFidelityInterval: [p(0), p(1)],
  minimumSourceIntervalPicoseconds: 1,
  maxIntegerBits: 256,
};
test('projection amplitudes flow through exact Bell fidelity to periodic capacity without squaring or multiplying return twice', () => {
  const r = evaluateOpticalModeLinkPipeline(request);
  assert.deepEqual(r.modeA.collectionProbability, f('9', '16'));
  assert.deepEqual(r.bell.acceptedPerSharedPhoton, f('9', '16'));
  assert.deepEqual(r.bell.weightedConditionalBellFidelity, f('1', '1'));
  assert.deepEqual(r.link.acceptedHeraldProbability, f('9', '16'));
  assert.equal(r.link.attemptPeriodPicoseconds, '5150000');
  assert.ok(Math.abs(r.link.acceptedHeraldRate.hz! - ((9 / 16) * 1e12) / 5150000) < 1e-8);
  assert.equal(r.hardwareAdvantageClaimAllowed, false);
});
test('one uncorrected arm reduces accepted yield and reveals which path; both dark arms cannot certify true Bell fidelity', () => {
  const bare = { ...node, mode: { contextId: 'bare', cells, maxIntegerBits: 256 } };
  const one = evaluateOpticalModeLinkPipeline({ ...request, nodeB: bare });
  assert.deepEqual(one.bell.acceptedPerSharedPhoton, f('9', '32'));
  assert.deepEqual(one.bell.weightedConditionalBellFidelity, f('1', '2'));
  assert.notEqual(one.pipelineDigest, evaluateOpticalModeLinkPipeline(request).pipelineDigest);
  const dark = evaluateOpticalModeLinkPipeline({
    ...request,
    nodeA: bare,
    nodeB: bare,
    falseHeraldProbability: p(1, 100),
  });
  assert.equal(dark.trueAcceptedBellFidelityDefined, false);
  assert.equal(dark.link.acceptedHeraldRate.hz, 0);
  assert.deepEqual(dark.link.clickConditionalBellFidelity, {
    lower: f('0', '1'),
    upper: f('1', '1'),
  });
});
test('canonical exact probability strings chain with no IEEE truncation, and cycle overflow is rejected', () => {
  const r = evaluateOpticalModeLinkPipeline({
    ...request,
    sourceProbability: { numerator: '9007199254740993', denominator: '18014398509481986' },
  });
  assert.deepEqual(r.link.acceptedHeraldProbability, f('9', '32'));
  assert.throws(
    () =>
      evaluateOpticalModeLinkPipeline({
        ...request,
        sourceProbability: { numerator: '01', denominator: '2' },
      }),
    /canonical|bounded/,
  );
  assert.throws(
    () =>
      evaluateOpticalModeLinkPipeline({
        ...request,
        nodeA: {
          ...node,
          baseCycle: { ...node.baseCycle, communicationHoldPicoseconds: Number.MAX_SAFE_INTEGER },
        },
      }),
    /overflow/,
  );
});
