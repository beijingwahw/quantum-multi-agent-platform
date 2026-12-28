import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateSpectralBanditProfile,
  type SpectralBanditRequest,
} from '../src/research/spectral-bandit-profile.js';
const access = {
  controlledEvolution: true,
  controlledInverse: true,
  controlledGuide: true,
  controlledGuideInverse: true,
};
const fixture: SpectralBanditRequest = {
  contextId: 'spectrum',
  alpha: 1,
  dimension: 3,
  groundMultiplicity: 1,
  energyTolerance: 0.01,
  excitationBands: [
    { id: 'near', multiplicity: 1, gapLower: 0.01, gapUpper: 0.01, guidingMass: [0, 0] },
    { id: 'far', multiplicity: 1, gapLower: 0.5, gapUpper: 0.5, guidingMass: [0.9999, 0.9999] },
  ],
  guidingGroundMass: [0.0001, 0.0001],
  access,
};
test('paper favorable guiding example preserves separate cold PAC and unique-ground comparisons', () => {
  const r = evaluateSpectralBanditProfile(fixture),
    expected = Math.sqrt(1 + 0.9999 / 0.25) / 0.01;
  assert.ok(r.guidedPacLeading!.lower! < expected && r.guidedPacLeading!.upper! > expected);
  assert.ok(r.guidedPacLeading!.upper! < 224);
  assert.equal(r.selectedLeadingComparison, 'cold-leading-lower');
  assert.ok(
    r.effectiveDimensionInterval![0] <= 1.0004 && r.effectiveDimensionInterval![1] >= 1.0004,
  );
  assert.equal(r.declaredGuidedOracleReady, true);
});
test('counts degenerate excited levels rather than distinct bands and refuses unknown unique-gap bound', () => {
  const { guidingGroundMass: unused, ...unguided } = fixture;
  assert.ok(unused);
  const spectrum = {
    ...unguided,
    dimension: 1000,
    excitationBands: [
      { id: 'near', multiplicity: 1, gapLower: 0.01, gapUpper: 0.01 },
      { id: 'far', multiplicity: 998, gapLower: 1, gapUpper: 1 },
    ],
  };
  const r = evaluateSpectralBanditProfile(spectrum);
  assert.ok(
    r.effectiveDimensionInterval![0] <= 1.0998 && r.effectiveDimensionInterval![1] >= 1.0998,
  );
  const uncertain = evaluateSpectralBanditProfile({
    ...spectrum,
    excitationBands: [
      { id: 'near', multiplicity: 1, gapLower: 0, gapUpper: 0.02 },
      spectrum.excitationBands[1]!,
    ],
  });
  assert.equal(uncertain.uniqueGroundLeading!.logUpper, null);
  const degenerate = evaluateSpectralBanditProfile({
    ...spectrum,
    dimension: 2,
    groundMultiplicity: 2,
    excitationBands: [],
  });
  assert.equal(degenerate.uniqueGroundLeading, null);
  assert.equal(degenerate.excitationGapInterval, null);
});
test('uncertain mass boxes remain conservative and missing overlap or oracle access is explicit', () => {
  const r = evaluateSpectralBanditProfile({
    ...fixture,
    guidingGroundMass: [0.0001, 0.05],
    excitationBands: [
      { ...fixture.excitationBands[0]!, guidingMass: [0, 0.2] },
      { ...fixture.excitationBands[1]!, guidingMass: [0.75, 0.9999] },
    ],
    access: { controlledEvolution: false, controlledInverse: true },
  });
  assert.equal(r.declaredGuidedOracleReady, false);
  assert.ok(r.guidedPacLeading!.upper! > Math.sqrt(1 + 0.9999 / 0.25) / 0.01);
  const blocked = evaluateSpectralBanditProfile({ ...fixture, guidingGroundMass: [0, 0.001] });
  assert.equal(blocked.guidedPacLeading, null);
  assert.throws(
    () => evaluateSpectralBanditProfile({ ...fixture, dimension: 4 }),
    /multiplicities/,
  );
  assert.throws(
    () => evaluateSpectralBanditProfile({ ...fixture, guidingGroundMass: [0.4, 0.4] }),
    /sum/,
  );
});

test('mass-box bounds contain every feasible grid allocation and endpoint gap combination', () => {
  const request: SpectralBanditRequest = {
    ...fixture,
    guidingGroundMass: [0.1, 0.6],
    excitationBands: [
      { id: 'near', multiplicity: 1, gapLower: 0.02, gapUpper: 0.15, guidingMass: [0.1, 0.7] },
      { id: 'far', multiplicity: 1, gapLower: 0.2, gapUpper: 0.8, guidingMass: [0.1, 0.8] },
    ],
  };
  const report = evaluateSpectralBanditProfile(request);
  let cases = 0;
  for (let g = 1; g <= 6; g++)
    for (let a = 1; a <= 7; a++) {
      const b = 10 - g - a;
      if (b < 1 || b > 8) continue;
      for (const da of [0.02, 0.15])
        for (const db of [0.2, 0.8]) {
          const factor =
            Math.sqrt(g / 10 / 0.01 ** 2 + a / 10 / da ** 2 + b / 10 / db ** 2) / Math.sqrt(0.1);
          assert.ok(report.guidedPacLeading!.lower! <= factor);
          assert.ok(report.guidedPacLeading!.upper! >= factor);
          cases++;
        }
    }
  assert.ok(cases > 100);
});
