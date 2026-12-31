import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteSingleShotTwoConditions } from '../src/research/css-finite-single-shot-two-condition-audit.js';
const r = {
  contraction: {
    checkRows: ['11'],
    dataGraph: {
      vertices: 2,
      edges: [{ u: 0, v: 1 }],
      scale: 2,
      maxConnectedSubsets: 10,
      maxGraphWork: 100,
    },
    checkGraph: { vertices: 1, edges: [], scale: 1, maxConnectedSubsets: 10, maxGraphWork: 100 },
    decoder: [
      { syndrome: '0', correction: '00' },
      { syndrome: '1', correction: '10' },
    ],
    inputClosenessCap: 1,
    measurementClosenessCap: 0,
    residualClosenessCap: 0,
    maxCensusWork: 100,
  },
  density: {
    vertices: 2,
    edges: [{ u: 1, v: 0 }],
    locations: [{ id: 'fault', propagatedSupport: '10' }],
    blocks: [
      {
        id: 'block',
        faultLocationIds: ['fault'],
        residualSupports: ['01'],
        correctionSupport: '10',
      },
    ],
    minimumLargeComponentSize: 2,
    requiredDensity: { numerator: 1, denominator: 2 },
    maxFamilyWork: 10,
  },
  blockMeasurementRecords: [{ blockId: 'block', measuredSyndrome: '1' }],
  maxContractionReplayWork: 100,
  maxDensityReplayFamilies: 10,
};
test('both finite analogues share graph and decoder corrections but never assert circuit-block completeness', () => {
  const a = auditCssFiniteSingleShotTwoConditions(r);
  assert.equal(a.status, 'both-finite-censuses-passed');
  assert.equal(a.certificate?.familyThresholdClaimAllowed, false);
  assert.equal(
    auditCssFiniteSingleShotTwoConditions({
      ...r,
      density: { ...r.density, requiredDensity: { numerator: 1, denominator: 1 } },
    }).status,
    'finite-condition-violation',
  );
  assert.throws(
    () =>
      auditCssFiniteSingleShotTwoConditions({
        ...r,
        blockMeasurementRecords: [{ blockId: 'block', measuredSyndrome: '0' }],
      }),
    /differs/,
  );
  assert.throws(
    () => auditCssFiniteSingleShotTwoConditions({ ...r, density: { ...r.density, edges: [] } }),
    /graph/,
  );
});
