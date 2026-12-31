import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from '../src/research/abstract-css-repeated-fault-decoder-envelope.js';
import { deriveAbstractCssDetectorBitOrderMenu } from '../src/research/abstract-css-detector-bit-order-menu.js';
import { verifyAbstractCssDetectorBitOrderMenu } from '../src/research/abstract-css-detector-bit-order-menu-replay.js';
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

test('original CSS syndrome and herald bit labels yield deduplicated structural permutations', () => {
  const decoder = { ...r, heraldedFaultKinds: ['idle' as const] },
    p = certifyAbstractCssRepeatedFaultDecoderEnvelope(decoder),
    request = { decoder, maximumIndependentDecoderWork: 10000000 };
  const q = deriveAbstractCssDetectorBitOrderMenu(request, p);
  assert.ok(q.certificate);
  assert.equal(q.certificate.originalBitCount, 7);
  assert.equal(q.certificate.labels.filter((x) => x.kind === 'syndrome' && x.terminal).length, 2);
  assert.equal(q.certificate.labels.filter((x) => x.kind === 'herald').length, 1);
  assert.ok(q.certificate.candidates.length >= 4);
  assert.ok(
    q.certificate.candidates.every(
      (x) => new Set(x.bitOrder).size === 7 && x.bitOrder.length === 7,
    ),
  );
  assert.equal(
    verifyAbstractCssDetectorBitOrderMenu(request, q).status,
    'verified-declared-CSS-detector-bit-order-menu',
  );
  const bad = structuredClone(q);
  bad.certificate.candidates[0]!.bitOrder[0] = 6;
  assert.equal(verifyAbstractCssDetectorBitOrderMenu(request, bad).status, 'proof-mismatch');
});
