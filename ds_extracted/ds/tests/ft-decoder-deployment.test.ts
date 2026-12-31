import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectFtDecoderDeployment as select,
  type FtDecoderDeploymentRequest,
} from '../src/research/ft-decoder-deployment.js';
const timing = {
  contextId: 'steady',
  modelDigest: 'model',
  tickUnit: 'tick',
  syndromePeriodTicks: 1,
  reactionDeadlineTicks: 20,
  layers: [
    {
      id: 'cnn',
      leftRadius: 1,
      rightRadius: 1,
      initiationTicks: 1,
      latencyTicks: 9,
      maxInFlight: 9,
      recurrentState: false,
      maxRetainedInputRows: 2,
    },
    {
      id: 'cnn2',
      leftRadius: 1,
      rightRadius: 1,
      initiationTicks: 1,
      latencyTicks: 9,
      maxInFlight: 9,
      recurrentState: false,
      maxRetainedInputRows: 2,
    },
  ],
};
const a = {
  id: 'a',
  codeId: 'd19',
  workloadId: 'work',
  noiseModelId: 'noise',
  endpointId: 'logical-round',
  evidenceOrigin: 'synthetic' as const,
  timing,
  logicalRounds: 10,
  physicalQubits: 100,
  fpgas: [
    {
      id: 'fpga',
      usedLuts: 1,
      availableLuts: 2,
      usedBram: 1,
      availableBram: 2,
      usedDsp: 1,
      availableDsp: 2,
    },
  ],
  heldoutSeriesId: 'held-a',
  heldoutModelDigest: 'model',
  heldoutTrials: 1000000,
  logicalFailures: 0,
};
const r: FtDecoderDeploymentRequest = {
  contextId: 'deployment',
  workloadId: 'work',
  noiseModelId: 'noise',
  endpointId: 'logical-round',
  evidenceOrigin: 'synthetic',
  assumption: 'declared-iid-heldout-uniform-round-risk',
  tickUnit: 'tick',
  reactionDeadlineTicks: 20,
  maxPhysicalQubits: 1000,
  maxFpgas: 4,
  maxRunTicks: 1000,
  confidenceFailureNumerator: 1,
  confidenceFailureDenominator: 20,
  logicalFailureBudgetNumerator: 1,
  logicalFailureBudgetDenominator: 10,
  candidates: [a],
};
test('reaction latency may exceed cadence when classical initiation and buffering are sufficient', () => {
  const q = select(r);
  assert.equal(q.selectedId, 'a');
  assert.equal(q.candidates[0]?.runtimeTicks, '29');
  assert.equal(q.candidates[0]?.physicalQubitTicks, '2900');
  assert.equal(q.hardwareOrLogicalAdvantageProved, false);
  const b = select({ ...r, candidates: [{ ...a, heldoutTrials: 10 }] });
  assert.ok(b.candidates[0]?.reasons.includes('logical-risk-budget'));
  assert.equal(b.selectedId, null);
});
test('per-FPGA overcapacity and evidence mismatch fail independently', () => {
  const b = select({ ...r, candidates: [{ ...a, fpgas: [{ ...a.fpgas[0]!, usedLuts: 3 }] }] });
  assert.ok(b.candidates[0]?.reasons.includes('classical-fpga-capacity'));
  assert.throws(
    () => select({ ...r, candidates: [{ ...a, heldoutModelDigest: 'wrong' }] }),
    /unmatched/,
  );
});

test('mixed time units or reaction deadlines cannot enter matched deployment Pareto ranking', () => {
  assert.throws(
    () => select({ ...r, candidates: [{ ...a, timing: { ...timing, tickUnit: 'ns' } }] }),
    /unmatched/,
  );
  assert.throws(
    () =>
      select({ ...r, candidates: [{ ...a, timing: { ...timing, reactionDeadlineTicks: 21 } }] }),
    /unmatched/,
  );
});
