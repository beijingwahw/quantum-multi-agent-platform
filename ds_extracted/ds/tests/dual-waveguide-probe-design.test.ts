import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDualWaveguideProbeDetection as plan } from '../src/research/dual-waveguide-probe-design.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
const base = {
  cavityWaveguideDecay: f(1),
  freeSpaceDecay: f(0),
  probeCavityWaveguideDecay: f(1, 10),
  probeAuxiliaryWaveguideDecay: f(2),
  mirrorDimerCoupling: f(0),
  probeDetuning: f(0),
};
const setting = (id: string, phase: number) => ({
  id,
  phaseQuarterPi: phase,
  incidentDetuning: f(0),
});
test('a fixed quarter-wave setting distinguishes dark transparency from reflection with an exact finite-shot error budget', () => {
  const x = plan({
    scenarios: [
      { id: 'one', signal: base, reference: { ...base, probeCavityWaveguideDecay: f(0) } },
    ],
    settings: [setting('half', 4), setting('quarter', 2)],
    readoutMode: 'all-attempts',
    errorProbability: f(1, 10),
  });
  assert.equal(x.robustFixedDecisionAdmitted, true);
  assert.equal(x.decision?.settingId, 'quarter');
  assert.deepEqual(x.bestCandidate?.worstCrossScenarioGap, r('1'));
  assert.deepEqual(x.decision?.fixedThreshold, r('1', '2'));
  assert.equal(x.decision?.sufficientIndependentObservations, '8');
  assert.equal(x.decision?.observationUnit, 'tracked-input-attempt');
  assert.equal(x.experimentalCalibrationVerified, false);
});
test('large paired contrast is not proof of a single fixed threshold when cross-scenario hypotheses overlap', () => {
  const uncoupled = {
    ...base,
    probeCavityWaveguideDecay: f(0),
    probeAuxiliaryWaveguideDecay: f(1),
  };
  const x = plan({
    scenarios: [
      {
        id: 'A',
        signal: { ...uncoupled, probeDetuning: f(1) },
        reference: { ...uncoupled, probeDetuning: f(2) },
      },
      {
        id: 'B',
        signal: { ...uncoupled, probeDetuning: f(0) },
        reference: { ...uncoupled, probeDetuning: f(1, 2) },
      },
    ],
    settings: [setting('same', 2)],
    readoutMode: 'all-attempts',
    errorProbability: f(1, 10),
  });
  assert.equal(x.robustFixedDecisionAdmitted, false);
  assert.equal(x.decision, undefined);
  assert.deepEqual(x.bestCandidate?.minimumPairedTotalVariation, r('1', '5'));
  assert.deepEqual(x.bestCandidate?.worstCrossScenarioGap, r('0'));
});
test('conditional click design cannot turn insufficient detection into an unconditional experiment budget', () => {
  const low = {
    ...base,
    probeCavityWaveguideDecay: f(0),
    probeAuxiliaryWaveguideDecay: f(1),
    freeSpaceDecay: f(5),
  };
  const x = plan({
    scenarios: [{ id: 'loss', signal: low, reference: low }],
    settings: [setting('q', 2)],
    readoutMode: 'aux-click-conditioned',
    minimumAuxDetection: f(19, 20),
    errorProbability: f(1, 10),
  });
  assert.equal(x.robustFixedDecisionAdmitted, false);
  assert.equal(x.bestCandidate, undefined);
  assert.equal(x.candidates[0]?.eligible, false);
  assert.throws(
    () =>
      plan({
        scenarios: [{ id: 'loss', signal: low, reference: low }],
        settings: [setting('q', 2)],
        readoutMode: 'aux-click-conditioned',
        errorProbability: f(1, 10),
      }),
    /floor/,
  );
});
