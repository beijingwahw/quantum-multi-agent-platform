import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateOpticalBellLinkBudget,
  optimizeOpticalCommunicationAllocation,
  type OpticalBellLinkBudgetRequest,
} from '../src/research/optical-bell-link-budget.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const node = (
  opticalSequencePicoseconds: number,
  communicationHoldPicoseconds: number,
  communicationAtoms: number,
) => ({ opticalSequencePicoseconds, communicationHoldPicoseconds, communicationAtoms });
const single: OpticalBellLinkBudgetRequest = {
  contextId: 'paper-declared-model',
  protocol: 'single-shared-photon',
  nodeA: node(508300, 10_000_000, 2),
  nodeB: node(508300, 10_000_000, 3),
  minimumSourceIntervalPicoseconds: 1,
  sourceProbability: p(1),
  inputTransmission: p(1),
  outputTransmission: p(1),
  conversionEfficiency: p(1),
  detectorEfficiency: p(1),
  acceptedPerSharedPhoton: p(6748, 10000),
  falseHeraldProbability: p(0),
  acceptedBellFidelity: p(9979, 10000),
  falseHeraldBellFidelityInterval: [p(0), p(1)],
  maxRationalBits: 256,
};
test('single shared photon acceptance appears once; intrinsic optical rate is not buffer-limited operational yield', () => {
  const r = evaluateOpticalBellLinkBudget(single);
  assert.equal(r.attemptPeriodPicoseconds, '5000000');
  assert.deepEqual(r.bindingResources, ['node-a-communication']);
  assert.equal(r.intrinsicSinglePhotonSequenceRate?.hz, ((6748 / 10000) * 1e12) / 508300);
  assert.equal(r.acceptedHeraldRate.hz, 134960);
  assert.equal(r.attemptRate.hz, 200000);
  assert.deepEqual(r.acceptedHeraldProbability, { numerator: '1687', denominator: '2500' });
  assert.deepEqual(r.minimumCommunicationAtomsAtPeriod, { a: '2', b: '2' });
  assert.ok(r.intrinsicSinglePhotonSequenceRate.hz > 1_300_000);
  assert.equal(r.hardwareAdvantageClaimAllowed, false);
});
test('two independent photons multiply both local probabilities and BSM once', () => {
  const r = evaluateOpticalBellLinkBudget({
    ...single,
    protocol: 'two-independent-photons',
    localA: {
      atomPhotonProbability: p(4, 5),
      conversionEfficiency: p(1, 2),
      detectorEfficiency: p(9, 10),
    },
    localB: {
      atomPhotonProbability: p(4, 5),
      conversionEfficiency: p(1, 2),
      detectorEfficiency: p(9, 10),
    },
    bellMeasurementProbability: p(1, 2),
    linkTransmission: p(1, 4),
  });
  assert.deepEqual(r.acceptedHeraldProbability, { numerator: '81', denominator: '5000' });
  assert.equal(r.intrinsicSinglePhotonSequenceRate, null);
  assert.equal(r.acceptedHeraldRate.hz, 3240);
});
test('accepted qubit-return fraction and click-conditional fidelity stay distinct; zero click has no conditional claim', () => {
  const r = evaluateOpticalBellLinkBudget({
    ...single,
    acceptedPerSharedPhoton: p(1, 2),
    falseHeraldProbability: p(1, 4),
    acceptedBellFidelity: p(9, 10),
  });
  assert.deepEqual(r.clickProbability, { numerator: '3', denominator: '4' });
  assert.deepEqual(r.acceptedFractionAmongClicks, { numerator: '2', denominator: '3' });
  assert.deepEqual(r.clickConditionalBellFidelity, {
    lower: { numerator: '3', denominator: '5' },
    upper: { numerator: '14', denominator: '15' },
  });
  const z = evaluateOpticalBellLinkBudget({ ...single, acceptedPerSharedPhoton: p(0) });
  assert.equal(z.acceptedFractionAmongClicks, null);
  assert.equal(z.clickConditionalBellFidelity, null);
  assert.throws(
    () =>
      evaluateOpticalBellLinkBudget({
        ...single,
        acceptedPerSharedPhoton: p(1),
        falseHeraldProbability: p(1, 2),
      }),
    /probability/,
  );
  assert.throws(
    () => evaluateOpticalBellLinkBudget({ ...single, nodeA: node(4, 3, 1) }),
    /shorter/,
  );
  assert.throws(
    () =>
      evaluateOpticalBellLinkBudget({ ...single, falseHeraldBellFidelityInterval: [p(1), p(0)] }),
    /Reversed/,
  );
});
test('minimum periodic interval matches an independent integer resource census for small atom counts', () => {
  for (let a = 1; a <= 4; a++)
    for (let b = 1; b <= 4; b++)
      for (let holdA = 2; holdA <= 7; holdA++)
        for (let holdB = 3; holdB <= 7; holdB++) {
          const input = {
            ...single,
            nodeA: node(2, holdA, a),
            nodeB: node(3, holdB, b),
            minimumSourceIntervalPicoseconds: 2,
          };
          const r = evaluateOpticalBellLinkBudget(input);
          let expected = 1;
          while (!(
            expected >= 2 &&
            expected >= 3 &&
            a * expected >= holdA &&
            b * expected >= holdB
          ))
            expected++;
          assert.equal(r.attemptPeriodPicoseconds, String(expected));
        }
});

test('resource allocation binary search equals exhaustive split of a fixed communication-atom budget', () => {
  for (let ha = 3; ha <= 9; ha++)
    for (let hb = 2; hb <= 10; hb++)
      for (let budget = 2; budget <= 12; budget++) {
        const r = optimizeOpticalCommunicationAllocation({
          nodeA: { opticalSequencePicoseconds: 2, communicationHoldPicoseconds: ha },
          nodeB: { opticalSequencePicoseconds: 1, communicationHoldPicoseconds: hb },
          minimumSourceIntervalPicoseconds: 3,
          totalCommunicationAtoms: budget,
        });
        let optimum = Infinity;
        for (let a = 1; a < budget; a++)
          optimum = Math.min(optimum, Math.max(3, Math.ceil(ha / a), Math.ceil(hb / (budget - a))));
        assert.equal(r.minimumAttemptPeriodPicoseconds, String(optimum));
        assert.ok(Number(r.minimumAtomsA) + Number(r.minimumAtomsB) <= budget);
        if (r.strictlyFasterRequiresAtoms !== null)
          assert.ok(Number(r.strictlyFasterRequiresAtoms) > budget);
      }
  const r = optimizeOpticalCommunicationAllocation({
    nodeA: { opticalSequencePicoseconds: 508300, communicationHoldPicoseconds: 10_000_000 },
    nodeB: { opticalSequencePicoseconds: 508300, communicationHoldPicoseconds: 10_000_000 },
    minimumSourceIntervalPicoseconds: 1,
    totalCommunicationAtoms: 5,
    maximumAttemptPeriodPicoseconds: 4_000_000,
  });
  assert.equal(r.minimumAttemptPeriodPicoseconds, '5000000');
  assert.equal(r.meetsPeriodRequirement, false);
  assert.equal(r.strictlyFasterRequiresAtoms, '6');
  assert.equal(r.unusedAtoms, '1');
});

test('equal two-photon product from different source/optics decomposition retains different model identity', () => {
  const base = {
    ...single,
    protocol: 'two-independent-photons' as const,
    localA: {
      atomPhotonProbability: p(4, 5),
      conversionEfficiency: p(1, 2),
      detectorEfficiency: p(1),
    },
    localB: { atomPhotonProbability: p(1), conversionEfficiency: p(1), detectorEfficiency: p(1) },
    bellMeasurementProbability: p(1, 2),
    linkTransmission: p(1),
  };
  const one = evaluateOpticalBellLinkBudget(base),
    two = evaluateOpticalBellLinkBudget({
      ...base,
      localA: {
        atomPhotonProbability: p(1, 2),
        conversionEfficiency: p(4, 5),
        detectorEfficiency: p(1),
      },
    });
  assert.deepEqual(one.acceptedHeraldProbability, two.acceptedHeraldProbability);
  assert.notEqual(one.modelDigest, two.modelDigest);
});
