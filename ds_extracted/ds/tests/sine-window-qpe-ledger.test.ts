import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planSineWindowDegree,
  evaluateCappedResidualBudget,
  verifySineWindowResourceLedger,
} from '../src/research/sine-window-qpe-ledger.js';
import type { SineWindowEnergyContext } from '../src/research/sine-window-qpe-ledger.js';
const context: SineWindowEnergyContext = {
  hamiltonianDigest: 'a'.repeat(64),
  energyWitnessDigest: 'b'.repeat(64),
  energyUnit: 'nHa',
  lowerBoundUnits: -213348005000,
  upperGroundBoundUnits: -208695044000,
  normalizationUnits: 179553300000,
  cutoffAllowanceUnits: 100000000,
  idealRmsAllowanceUnits: 999875,
};
test('published rounded FeMoco model reproduces the degree and updated upper witness reduction', () => {
  const r = planSineWindowDegree(context),
    old = planSineWindowDegree({ ...context, upperGroundBoundUnits: -208290000000 });
  assert.equal(r.sufficientDegree, '64472');
  assert.equal(old.sufficientDegree, '67125');
  assert.equal(r.minimumPhaseRegisterBits, 16);
  assert.equal(old.minimumPhaseRegisterBits, 17);
  assert.notEqual(old.contextDigest, r.contextDigest);
});
test('exact degree is the smallest under conservative rational pi envelope across 100 models', () => {
  let seed = 372;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let i = 0; i < 100; i++) {
    const lambda = 1 + draw(1000),
      g = draw(lambda + 1),
      e = 1 + draw(20);
    const r = planSineWindowDegree({
      ...context,
      lowerBoundUnits: 0,
      upperGroundBoundUnits: g,
      normalizationUnits: lambda,
      cutoffAllowanceUnits: 0,
      idealRmsAllowanceUnits: e,
    });
    const j = BigInt(r.sufficientDegree),
      n = 355n ** 2n * BigInt(g) * BigInt(2 * lambda - g),
      d = BigInt(226 * e) ** 2n;
    assert.ok((j + 1n) ** 2n * d >= n);
    if (j > 0n) assert.ok(j * j * d < n);
    assert.ok(1n << BigInt(r.minimumPhaseRegisterBits) >= j + 2n);
  }
  assert.throws(
    () => planSineWindowDegree({ ...context, normalizationUnits: 1 }),
    /monotone-slope/,
  );
});
test('orthogonal residual adds squared amplitude times capped squared loss, not a free accuracy claim', () => {
  const c = {
    ...context,
    lowerBoundUnits: 0,
    upperGroundBoundUnits: 10,
    normalizationUnits: 20,
    cutoffAllowanceUnits: 0,
    idealRmsAllowanceUnits: 1,
  };
  const request = {
    context: c,
    referenceCircuitDigest: 'c'.repeat(64),
    candidateCircuitDigest: 'd'.repeat(64),
    orthogonalResidualProofDigest: 'e'.repeat(64),
    residualAmplitudeBoundNumerator: 1,
    residualAmplitudeBoundDenominator: 10,
    referenceRmsBoundUnits: 2,
    targetRmsUnits: 3,
    falseLowMarginUnits: 10,
  };
  const r = evaluateCappedResidualBudget(request);
  assert.deepEqual(r.addedMeanSquaredLossBound, { numerator: '1', denominator: '1' });
  assert.deepEqual(r.totalMeanSquaredLossBound, { numerator: '5', denominator: '1' });
  assert.deepEqual(r.falseLowProbabilityUpper, { numerator: '1', denominator: '20' });
  assert.equal(r.status, 'within-declared-rms-budget');
  assert.equal(
    evaluateCappedResidualBudget({ ...request, targetRmsUnits: 2 }).status,
    'exceeds-declared-rms-budget',
  );
  assert.throws(
    () => evaluateCappedResidualBudget({ ...request, orthogonalResidualProofDigest: 'unverified' }),
    /Invalid/,
  );
});
test('walk boundaries and all preparation overhead are charged with exact integers; wrong degree and omitted queries refuse', () => {
  const plan = planSineWindowDegree(context);
  const r = {
    context,
    contextDigest: plan.contextDigest,
    compilerArtifactDigest: 'f'.repeat(64),
    referenceDegree: 64472,
    phaseRegisterBits: 17,
    logicalQubits: 734,
    queryGroups: [
      { id: 'interior', count: 64456, tPerOccurrence: 38756 },
      { id: 'boundary', count: 16, tPerOccurrence: 38916 },
    ],
    overheadGroups: [
      { id: 'join', count: 17, tPerOccurrence: 148 },
      { id: 'fold', count: 2, tPerOccurrence: 56 },
      { id: 'window', count: 1, tPerOccurrence: 72934 },
      { id: 'iqft', count: 1, tPerOccurrence: 17066 },
      { id: 'catalyst', count: 1, tPerOccurrence: 1036 },
    ],
  };
  const report = verifySineWindowResourceLedger(r);
  assert.equal(report.queryTCount, '2498679392');
  assert.equal(report.totalTCount, '2498773056');
  assert.equal(report.logicalQubitTVolume, '1834099423104');
  assert.throws(
    () => verifySineWindowResourceLedger({ ...r, phaseRegisterBits: 15 }),
    /phase register/,
  );
  assert.throws(
    () => verifySineWindowResourceLedger({ ...r, queryGroups: r.queryGroups.slice(0, 1) }),
    /execute every/,
  );
  assert.throws(
    () => verifySineWindowResourceLedger({ ...r, contextDigest: '0'.repeat(64) }),
    /Invalid/,
  );
});
