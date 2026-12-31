import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AbstractCssRepeatedFaultDecoderEnvelopeRequest } from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import {
  compileAbstractCssDecoderLookupControllerArtifact,
  type AbstractCssDecoderLookupControllerArtifactRequest,
} from '../src/research/abstract-css-decoder-lookup-controller-artifact.js';
import { materializeAbstractCssDecoderPauliFrameIntent } from '../src/research/abstract-css-decoder-pauli-frame-intent.js';
import { verifyAbstractCssDecoderPauliFrameIntent } from '../src/research/abstract-css-decoder-pauli-frame-intent-replay.js';
const round = {
  dataIds: ['a', 'b', 'c'],
  checks: [
    { id: 'z0', basis: 'Z' as const, dataIds: ['a', 'b'] },
    { id: 'z1', basis: 'Z' as const, dataIds: ['b', 'c'] },
  ],
  gateOrder: [
    { id: 'za', checkId: 'z0', dataId: 'a' },
    { id: 'zb0', checkId: 'z0', dataId: 'b' },
    { id: 'zb1', checkId: 'z1', dataId: 'b' },
    { id: 'zc', checkId: 'z1', dataId: 'c' },
  ],
  maximumWork: 10000,
};
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
  census: {
    rounds: [round, round],
    idleLocations: [{ id: 'idle-a', roundIndex: 1, beforeGateIndex: 0, dataId: 'a' }],
    maximumIndependentOrderWorkPerRound: 10000,
    maximumAggregateOrderWork: 40000,
    maximumFaultWeight: 1,
    maximumFaultCombinations: 10000,
    maximumFaultWork: 1000000,
  },
  maximumIndependentCensusWork: 10000000,
  faultProbabilityByKind: { prep: f(0), gate: f(0), idle: f(1, 2), measurement: f(0) },
  maxRationalBits: 1024,
  maximumDecoderWork: 1000000,
  maximumDetectorCosetEntries: 1000,
};

test('verified declared pure-Y record maps chosen canonical coset into original data frame intent', () => {
  const decoder = { ...r, conditionalPauliProbabilitiesByKind: { idle: [f(0), f(0), f(1)] } },
    controller: AbstractCssDecoderLookupControllerArtifactRequest = {
      decoder,
      maximumIndependentDecoderWork: 10000000,
      maximumDagNodes: 100,
      maximumDagWork: 10000,
      maximumEncodedBytes: 10000,
      completeRecordAvailableTick: 10,
      bitTestTicks: 2,
      terminalServiceTicks: 1,
      latestLookupCompleteTick: 100,
    },
    p = compileAbstractCssDecoderLookupControllerArtifact(controller);
  assert.ok(p.certificate?.decoder.certificate);
  const row = p.certificate.decoder.certificate.rows.find((x) => x.selectedCoset !== '000:000');
  assert.ok(row);
  const req = { controller, record: row.detector },
    intent = materializeAbstractCssDecoderPauliFrameIntent(req, p);
  assert.ok(intent.certificate);
  assert.deepEqual(intent.certificate.updates, [{ dataId: 'a', x: 1, z: 1, pauli: 'Y' }]);
  assert.equal(
    verifyAbstractCssDecoderPauliFrameIntent(req, intent).status,
    'verified-declared-CSS-Pauli-frame-intent',
  );
  const bad = structuredClone(intent);
  bad.certificate.updates[0]!.dataId = 'b';
  assert.equal(verifyAbstractCssDecoderPauliFrameIntent(req, bad).status, 'proof-mismatch');
  const unknown = materializeAbstractCssDecoderPauliFrameIntent({ ...req, record: '111111' }, p);
  assert.equal(unknown.certificate, null);
});
