import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteSingleShotBothSectors } from '../src/research/css-finite-single-shot-both-sector-audit.js';
const rows = ['1111000', '1100110', '1010101'];
const structure = {
  shadowContraction: {
    shadow: {
      qubits: 7,
      checkRows: rows,
      dataScale: 2,
      syndromeScale: 2,
      maximumDataCloseness: 1,
      maxConnectedSubsets: 1000,
      maxGraphWork: 10000,
      maxShadowWork: 100000,
    },
    contraction: {
      stabilizerRows: rows,
      errorScale: 1,
      syndromeFaultScale: 1,
      theta: { numerator: 0, denominator: 1 },
      gamma: { numerator: 2, denominator: 1 },
      maxCensusStates: 1000,
      maxPairWork: 10000,
    },
    maxShadowReplayWork: 100000,
    maxContractionReplayWork: 100000,
  },
  confinement: { scale: 2, maxSyndromeStates: 1000, maxTransitions: 10000, maxReplayWork: 10000 },
  locality: { maxRadius: 1, maxWork: 10000 },
};
const r = {
  xSector: {
    structure,
    distance: { maxWeight: 4, maxCombinationsPerDirection: 100000, maxHalfRecords: 10000 },
    maxDistanceProofNodes: 10000,
  },
  zSector: structure,
};
test('Steane CSS finite both-sector audit checks positive distance scale with matched single-error decoders', () => {
  const p = auditCssFiniteSingleShotBothSectors(r);
  assert.equal(p.status, 'finite-both-sector-checks-pass');
  assert.equal(p.certificate?.logicalQubits, 1);
  assert.equal(p.certificate?.exactDistance, 3);
  assert.equal(p.certificate?.conservativeFiniteScale, 2);
  assert.equal(p.certificate?.asymptoticThresholdEstablished, false);
  assert.throws(
    () =>
      auditCssFiniteSingleShotBothSectors({
        ...r,
        zSector: {
          ...structure,
          shadowContraction: {
            ...structure.shadowContraction,
            contraction: {
              ...structure.shadowContraction.contraction,
              stabilizerRows: rows.slice(1),
            },
          },
        },
      }),
    /swapped/,
  );
});
