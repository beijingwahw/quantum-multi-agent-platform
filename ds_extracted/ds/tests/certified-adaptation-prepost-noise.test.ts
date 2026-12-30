import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAdaptationPrepostNoise,
  type CertifiedAdaptationPrepostNoiseRequest,
} from '../src/research/certified-adaptation-prepost-noise.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const swap = Array.from({ length: 16 }, (_, i) =>
  Array.from({ length: 16 }, (_, j) => c(i === (j === 14 ? 1 : j === 1 ? 14 : j) ? 1 : 0)),
);
const r: CertifiedAdaptationPrepostNoiseRequest = {
  selectedSwitch: {
    adaptation: {
      originalCode: [basis(8, 0), basis(8, 7)],
      combinedErrors: [
        { id: 'I', family: 'existing', matrix: flip(8, 0) },
        { id: 'X1', family: 'existing', matrix: flip(8, 1) },
        { id: 'X2X3', family: 'new', matrix: flip(8, 6) },
      ],
      ancillaryErrorModels: [{ addedQubits: 1, errors: [{ id: 'I', matrix: flip(2, 0) }] }],
      candidates: [{ id: 'clean', addedQubits: 1, codeVectors: [basis(16, 0), basis(16, 1)] }],
      maxWork: 100000,
      maxRationalBits: 256,
    },
    transports: [{ candidateId: 'clean', preparedAncilla: [c(1), c(0)], physicalUnitary: swap }],
    maxTransportWork: 100000,
    maxTotalWork: 300000,
  },
  preTransportNoise: [
    { id: 'source-I', matrix: flip(8, 0), weight: { numerator: 1, denominator: 1 } },
  ],
  postTransportNoise: [
    { id: 'target-I', matrix: flip(16, 0), weight: { numerator: 3, denominator: 4 } },
    { id: 'target-X', matrix: flip(16, 2), weight: { numerator: 1, denominator: 4 } },
  ],
  maxSpanWork: 100000,
  maxRecoveryWork: 2000000,
  maxCompositionWork: 1000000,
  maxAdaptedRecoveryWork: 5000000,
  maxTotalWork: 10000000,
};
test('pre-switch errors are actually conjugated into target frame before combined span and recovery checks', () => {
  const passing = certifyAdaptationPrepostNoise(r);
  assert.equal(passing.status, 'exact-prepost-adapted-logical-channel-certified');
  const sourceX = certifyAdaptationPrepostNoise({
    ...r,
    preTransportNoise: [
      { id: 'source-X1', matrix: flip(8, 1), weight: { numerator: 1, denominator: 1 } },
    ],
    postTransportNoise: [
      { id: 'target-I', matrix: flip(16, 0), weight: { numerator: 1, denominator: 1 } },
    ],
  });
  assert.equal(sourceX.status, 'effective-channel-recovery-not-certified');
  if (sourceX.status === 'effective-channel-recovery-not-certified')
    assert.equal(sourceX.channel.status, 'post-switch-noise-span-not-certified');
  assert.equal(
    certifyAdaptationPrepostNoise({
      ...r,
      preTransportNoise: [{ ...r.preTransportNoise[0]!, weight: { numerator: 1, denominator: 2 } }],
    }).status,
    'pre-or-post-noise-not-trace-preserving',
  );
});
