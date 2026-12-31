import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileGkpWeylShotAdmissionArtifact } from '../src/core/qpu/gkp-weyl-shot-admission-artifact.js';
import { verifyGkpWeylShotAdmissionArtifact } from '../src/core/qpu/gkp-weyl-shot-admission-artifact-replay.js';
const theta = { lower: 1, upper: 1, denominator: 1, failureNumerator: 0, failureDenominator: 1 };
test('prospective unequal Weyl plan is not observation evidence; matching supplied records replay', () => {
  const plan = {
    first: { radiusNumerator: 1, radiusDenominator: 4, shotCost: 1, maximumShots: 1000 },
    second: { radiusNumerator: 1, radiusDenominator: 4, shotCost: 2, maximumShots: 1000 },
    calibrationFailureNumerator: 0,
    targetJointFailureNumerator: 100000000,
    exponentialRationalPower: 32,
    maximumWork: 100000,
  };
  const initial = compileGkpWeylShotAdmissionArtifact({ plan });
  assert.ok(initial.certificate);
  assert.equal(initial.certificate.decision, 'prospective-plan-only');
  const group = (settingId: string, n: number) => ({
    settingId,
    sampleScale: 10,
    quantizationErrorUnits: 0,
    samplingRadiusNumerator: 1,
    samplingRadiusDenominator: 4,
    samples: Array.from({ length: n }, (_, i) => ({
      id: settingId + i,
      realUnits: 10,
      imagUnits: 0,
    })),
  });
  const observed = {
    contextId: 'declared',
    assumption:
      'iid-within-each-separate-true-unit-circle-ensemble-and-declared-quantization' as const,
    thetaAOverPi: theta,
    thetaBOverPi: theta,
    first: group('A', initial.certificate.independentPlanReplay.certificate.firstShots),
    second: group('B', initial.certificate.independentPlanReplay.certificate.secondShots),
  };
  const r = { plan, observed },
    p = compileGkpWeylShotAdmissionArtifact(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.decision, 'conditional-observed-entanglement-certified');
  assert.equal(
    verifyGkpWeylShotAdmissionArtifact(r, p).status,
    'verified-GKP-Weyl-shot-admission-artifact',
  );
  assert.equal(
    compileGkpWeylShotAdmissionArtifact({
      ...r,
      observed: {
        ...observed,
        first: { ...observed.first, samples: observed.first.samples.slice(1) },
      },
    }).status,
    'GKP-Weyl-core-observed-shot-plan-mismatch',
  );
});
