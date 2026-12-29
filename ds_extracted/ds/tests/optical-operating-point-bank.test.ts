import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectOpticalOperatingPoint,
  type OpticalOperatingPointBankRequest,
} from '../src/research/optical-operating-point-bank.js';
import type { OpticalModeLinkPipelineRequest } from '../src/research/optical-mode-link-pipeline.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
function pipe(mask: number[], alternating: boolean): OpticalModeLinkPipelineRequest {
  const cells = Array.from({ length: 4 }, (_, i) => ({
    id: `x${i}`,
    written: c(1, 0, 2),
    collectedMode: c(1, 0, 2),
    localReturn0: c(alternating && i % 2 ? -1 : 1),
    localReturn1: c(alternating && i % 2 ? -1 : 1),
  }));
  const node = {
    mode: {
      contextId: 'mode',
      cells,
      maxIntegerBits: 256,
      compensation: {
        phaseByCell: cells.map((s, i) => ({ cellId: s.id, phase: c(mask[i]!) })),
        survivalAmplitude: c(1),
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
  return {
    contextId: alternating ? 'alternating' : 'flat',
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
}
const candidate = (candidateId: string, mask: number[]) => ({
  candidateId,
  scenarios: [
    { scenarioId: 'alt', pipeline: pipe(mask, true) },
    { scenarioId: 'flat', pipeline: pipe(mask, false) },
  ],
});
const req: OpticalOperatingPointBankRequest = {
  contextId: 'robust-bank',
  minimumClickConditionalBellFidelity: p(99, 100),
  maxIntegerBits: 256,
  candidates: [
    candidate('perfect-alt', [1, -1, 1, -1]),
    candidate('perfect-flat', [1, 1, 1, 1]),
    candidate('robust', [1, 1, 1, -1]),
  ],
};
test('robust common phase command admits both uncertainty scenarios rather than cherry-picking perfect compensation', () => {
  const r = selectOpticalOperatingPoint(req);
  assert.equal(r.selectedCandidateId, 'robust');
  const winner = r.candidateOutcomes.find((x) => x.candidateId === 'robust')!;
  assert.equal(winner.feasible, true);
  assert.deepEqual(winner.worstConditionalFidelity, { numerator: '1', denominator: '1' });
  assert.ok(Math.abs(winner.worstAcceptedRate.hz! - 0.25e12 / 5150000) < 1e-8);
  assert.equal(r.candidateOutcomes.filter((x) => !x.feasible).length, 2);
  assert.equal(r.hardwareAdvantageClaimAllowed, false);
  const reversed = selectOpticalOperatingPoint({
    ...req,
    candidates: [...req.candidates]
      .reverse()
      .map((x) => ({ ...x, scenarios: [...x.scenarios].reverse() })),
  });
  assert.deepEqual(reversed, r);
});
test('scenario-dependent mask commands, missing scenarios and unmatched physical resources are rejected', () => {
  const dishonest = {
    candidateId: 'cheat',
    scenarios: [
      { scenarioId: 'alt', pipeline: pipe([1, -1, 1, -1], true) },
      { scenarioId: 'flat', pipeline: pipe([1, 1, 1, 1], false) },
    ],
  };
  assert.throws(
    () => selectOpticalOperatingPoint({ ...req, candidates: [dishonest] }),
    /changes across/,
  );
  const incomplete = { ...req.candidates[1]!, scenarios: [req.candidates[1]!.scenarios[0]!] };
  assert.throws(
    () => selectOpticalOperatingPoint({ ...req, candidates: [req.candidates[0]!, incomplete] }),
    /Incomplete/,
  );
  const changed = {
    ...req.candidates[2]!,
    scenarios: req.candidates[2]!.scenarios.map((s) => ({
      ...s,
      pipeline: { ...s.pipeline, sourceProbability: p(1, 2) },
    })),
  };
  assert.throws(
    () => selectOpticalOperatingPoint({ ...req, candidates: [req.candidates[0]!, changed] }),
    /resources/,
  );
  const impossible = selectOpticalOperatingPoint({
    ...req,
    candidates: req.candidates.slice(0, 2),
  });
  assert.equal(impossible.selectedCandidateId, null);
});
