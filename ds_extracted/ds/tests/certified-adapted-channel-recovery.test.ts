import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAdaptedChannelRecovery,
  type CertifiedAdaptedChannelRecoveryRequest,
} from '../src/research/certified-adapted-channel-recovery.js';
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
const coherent = (sign: number) =>
  Array.from({ length: 16 }, (_, i) =>
    Array.from({ length: 16 }, (_, j) => c(i === j ? 1 : 0, (i ^ 2) === j ? sign : 0, 2)),
  );
const r: CertifiedAdaptedChannelRecoveryRequest = {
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
  postTransportNoise: [
    { id: 'plus', matrix: coherent(1), weight: { numerator: 1, denominator: 1 } },
    { id: 'minus', matrix: coherent(-1), weight: { numerator: 1, denominator: 1 } },
  ],
  maxSpanWork: 100000,
  maxRecoveryWork: 2000000,
  maxTotalWork: 5000000,
};
test('selected adapted code transport and coherent Kraus span membership bind actual target recovery to old/new declared errors', () => {
  const e = certifyAdaptedChannelRecovery(r);
  assert.equal(e.status, 'exact-adapted-transport-and-span-bound-channel-recovery-certified');
  assert.equal(e.span?.status, 'exact-target-span-included');
  if (e.status !== 'exact-adapted-transport-and-span-bound-channel-recovery-certified')
    throw new Error('Expected complete adapted channel');
  assert.equal(e.addedRegisterQubits, 1);
  const unrelated = certifyAdaptedChannelRecovery({
    ...r,
    postTransportNoise: [
      { id: 'uncharacterized', matrix: flip(16, 1), weight: { numerator: 1, denominator: 1 } },
    ],
  });
  assert.equal(unrelated.status, 'post-switch-noise-span-not-certified');
});
