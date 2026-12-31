import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSurfaceCodeScalingEnvelope,
  auditSurfaceFtEstimateUnderScaling,
  selectSurfaceFtEstimateUnderScaling,
} from '../src/research/surface-code-scaling-envelope.js';
const v = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
const base = {
  anchorDistance: 7,
  calibrationMidDistance: 5,
  maximumDistance: 41,
  patchCount: 1,
  cycleNanoseconds: 1100,
  dataEchoesPerCycle: 2,
  checkEchoesPerCycle: 1,
  targetLogicalErrorPerCycle: { numerator: 1, denominator: 100000 },
  regions: [
    {
      id: 'r',
      anchorLogicalErrorUpper: { numerator: 143, denominator: 100000 },
      suppressionLower: { numerator: 214, denominator: 100 },
      perRingGrowthUpper: { numerator: 25, denominator: 1000 },
    },
  ],
  coolingStages: [
    {
      id: 'cold',
      pulseEnergyAttojoules: 16000,
      coolingNanowatts: 200000,
      reservedOtherNanowatts: 0,
    },
  ],
};
test('conditional Willow-style model gives finite optimal odd distance, not unlimited threshold extrapolation', () => {
  const a = evaluateSurfaceCodeScalingEnvelope(base);
  assert.equal(a.minimumErrorDistanceWithinThermalBudget, 35);
  const b = evaluateSurfaceCodeScalingEnvelope({
    ...base,
    regions: [{ ...base.regions[0]!, perRingGrowthUpper: { numerator: 4, denominator: 100 } }],
  });
  assert.equal(b.minimumErrorDistanceWithinThermalBudget, 25);
  assert.ok(
    Math.abs(v(a.rows[1]!.worstLogicalErrorModel) / (143 / 100000) - 1.025 ** 3 / 2.14) < 1e-15,
  );
  assert.equal(b.status, 'no-target-distance-in-declared-model');
});
test('echo-only stage arithmetic distinguishes same patch size with different stage bottlenecks', () => {
  const r = evaluateSurfaceCodeScalingEnvelope({
    ...base,
    anchorDistance: 25,
    maximumDistance: 25,
    patchCount: 8,
    coolingStages: [
      {
        id: 'cold',
        pulseEnergyAttojoules: 16000,
        coolingNanowatts: 200000,
        reservedOtherNanowatts: 0,
      },
      { id: 'mix', pulseEnergyAttojoules: 160, coolingNanowatts: 19000, reservedOtherNanowatts: 0 },
    ],
  });
  const row = r.rows[0]!;
  assert.equal(row.physicalQubitsPerPatch, 1249);
  assert.equal(row.echoPulsesPerPatchPerCycle, 1874);
  assert.equal(row.cooling[0]!.maxPatches, '7');
  assert.equal(row.cooling[1]!.maxPatches, '69');
  assert.equal(r.status, 'echo-thermal-cap-infeasible');
  assert.ok(Math.abs(v(row.cooling[0]!.echoNanowatts) - (8 * 1874 * 16000) / 1100) < 1e-8);
});
test('64 independent direct closed-form growth models and heat budgets agree with recurrence', () => {
  let seed = 91;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const r = draw(7) / 100,
      lambda = 1 + draw(30) / 10,
      patchCount = 1 + draw(20);
    const a = evaluateSurfaceCodeScalingEnvelope({
      ...base,
      maximumDistance: 17,
      patchCount,
      regions: [
        {
          ...base.regions[0]!,
          suppressionLower: { numerator: Math.round(100 * lambda), denominator: 100 },
          perRingGrowthUpper: { numerator: Math.round(100 * r), denominator: 100 },
        },
      ],
    });
    for (const row of a.rows) {
      const j = (row.distance - 7) / 2,
        expected = ((143 / 100000) * (1 + r) ** (j * j + 2 * j)) / lambda ** j;
      assert.ok(Math.abs(v(row.worstLogicalErrorModel) - expected) < 1e-12);
      assert.equal(
        row.withinThermalBudget,
        (patchCount * (3 * row.distance ** 2 - 1) * 16000) / 1100 <= 200000,
      );
    }
  }
});
test('all declared regions constrain target and invalid calibration or cooling fails closed', () => {
  const a = evaluateSurfaceCodeScalingEnvelope({
    ...base,
    regions: [
      ...base.regions,
      { ...base.regions[0]!, id: 'bad', perRingGrowthUpper: { numerator: 1, denominator: 10 } },
    ],
  });
  assert.equal(a.rows[1]!.worstRegionId, 'bad');
  assert.throws(
    () => evaluateSurfaceCodeScalingEnvelope({ ...base, calibrationMidDistance: 9 }),
    /Invalid/,
  );
});
test('scenario audit binds real FT estimate and cannot upgrade a baseline rejection', () => {
  const scaling = {
    anchorDistance: base.anchorDistance,
    calibrationMidDistance: base.calibrationMidDistance,
    dataEchoesPerCycle: base.dataEchoesPerCycle,
    checkEchoesPerCycle: base.checkEchoesPerCycle,
    coolingStages: base.coolingStages,
    regions: base.regions,
  };
  const model = {
    profile: { logicalQubits: 8, couplings: 1, depth: 1 },
    distance: 25,
    assumptions: { cycleTimeUs: 1.1 },
    scaling,
  };
  const one = auditSurfaceFtEstimateUnderScaling(model);
  assert.equal(one.estimate.blocks, 8);
  assert.equal(one.scenario.distance, 25);
  assert.equal(one.scenario.withinThermalBudget, false);
  assert.equal(one.passesAdditionalDeclaredChecks, false);
  assert.equal(one.estimate.meetsBudget, true);
  const hot = auditSurfaceFtEstimateUnderScaling({
    ...model,
    scaling: {
      ...scaling,
      coolingStages: [{ ...base.coolingStages[0]!, coolingNanowatts: 1000000 }],
      regions: [
        {
          ...base.regions[0]!,
          anchorLogicalErrorUpper: { numerator: 1, denominator: 1000000000 },
          perRingGrowthUpper: { numerator: 0, denominator: 1 },
        },
      ],
    },
  });
  assert.equal(hot.passesAdditionalDeclaredChecks, true);
  assert.equal(
    auditSurfaceFtEstimateUnderScaling({
      ...model,
      assumptions: { ...model.assumptions, pPhys: 0.008 },
      scaling: {
        ...scaling,
        coolingStages: [{ ...base.coolingStages[0]!, coolingNanowatts: 1000000 }],
      },
    }).passesAdditionalDeclaredChecks,
    false,
  );
});
test('raw extrapolation above unit probability remains flagged instead of silently clipping to pass', () => {
  const a = evaluateSurfaceCodeScalingEnvelope({
    ...base,
    maximumDistance: 15,
    regions: [
      {
        ...base.regions[0]!,
        anchorLogicalErrorUpper: { numerator: 1, denominator: 2 },
        suppressionLower: { numerator: 1, denominator: 1 },
        perRingGrowthUpper: { numerator: 1, denominator: 1 },
      },
    ],
  });
  assert.ok(a.rows[1]!.rawModelOutsideProbabilityRange);
  assert.equal(a.rows[1]!.meetsTarget, false);
  assert.equal(a.minimumErrorDistanceWithinThermalBudget, 7);
});

test('finite surface scan matches all fixed audits and cannot cross unmodeled architectures', () => {
  const scaling = {
    anchorDistance: base.anchorDistance,
    calibrationMidDistance: base.calibrationMidDistance,
    dataEchoesPerCycle: base.dataEchoesPerCycle,
    checkEchoesPerCycle: base.checkEchoesPerCycle,
    coolingStages: base.coolingStages,
    regions: [{ ...base.regions[0]!, perRingGrowthUpper: { numerator: 0, denominator: 1 } }],
  };
  const r = {
    profile: { logicalQubits: 8, couplings: 1, depth: 1 },
    maximumDistance: 31,
    assumptions: { cycleTimeUs: 1.1 },
    scaling,
  };
  const a = selectSurfaceFtEstimateUnderScaling(r);
  assert.equal(a.status, 'optimal-in-declared-distance-range');
  assert.equal(a.selectedAudit.estimate.code.d, 17);
  const each = Array.from({ length: 13 }, (_, i) =>
    auditSurfaceFtEstimateUnderScaling({ ...r, distance: 7 + 2 * i }),
  );
  assert.deepEqual(
    a.candidates.map((x) => x.passesAdditionalDeclaredChecks),
    each.map((x) => x.passesAdditionalDeclaredChecks),
  );
  const best = each
    .filter((x) => x.passesAdditionalDeclaredChecks)
    .sort((x, y) => x.estimate.totalPhysicalQubits - y.estimate.totalPhysicalQubits)[0]!;
  assert.deepEqual(a.selectedAudit, best);
  const blocked = selectSurfaceFtEstimateUnderScaling({
    ...r,
    scaling: {
      ...scaling,
      regions: [{ ...scaling.regions[0]!, perRingGrowthUpper: { numerator: 4, denominator: 100 } }],
    },
  });
  assert.equal(blocked.status, 'no-feasible-distance-in-declared-range');
  assert.equal(blocked.selectedAudit.passesAdditionalDeclaredChecks, false);
  assert.equal(blocked.selectedAudit.estimate.code.family, 'surface');
});
