import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedOperationalAdaptation,
  type CertifiedOperationalAdaptationSelectionRequest,
} from '../src/research/certified-operational-adaptation-selection.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const swap = Array.from({ length: 16 }, (_, i) =>
  Array.from({ length: 16 }, (_, j) => c(i === (j === 14 ? 1 : j === 1 ? 14 : j) ? 1 : 0)),
);
const post = [
  { id: 'target-I', matrix: flip(16, 0), weight: { numerator: 3, denominator: 4 } },
  { id: 'target-X', matrix: flip(16, 2), weight: { numerator: 1, denominator: 4 } },
];
const r: CertifiedOperationalAdaptationSelectionRequest = {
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
  preTransportNoise: [
    { id: 'source-I', matrix: flip(8, 0), weight: { numerator: 1, denominator: 1 } },
  ],
  alternatives: [
    {
      id: 'good',
      declaredResourceCost: 2,
      transport: { candidateId: 'clean', preparedAncilla: [c(1), c(0)], physicalUnitary: swap },
      postTransportNoise: post,
    },
    {
      id: 'bad',
      declaredResourceCost: 1,
      transport: {
        candidateId: 'clean',
        preparedAncilla: [c(1), c(0)],
        physicalUnitary: flip(16, 0),
      },
      postTransportNoise: post,
    },
  ],
  maxTransportWork: 100000,
  maxSwitchWork: 300000,
  maxSpanWork: 100000,
  maxRecoveryWork: 2000000,
  maxCompositionWork: 1000000,
  maxAdaptedRecoveryWork: 5000000,
  maxWorkPerCandidate: 10000000,
  maxCandidateChecks: 2,
  maxTotalWork: 20000000,
};
test('completed leaking lower-ranked switch witness can be excluded, but an unresolved proof cannot', () => {
  const e = selectCertifiedOperationalAdaptation(r);
  assert.equal(e.status, 'minimum-ranked-declared-operational-adaptation-certified');
  assert.equal(e.selected?.id, 'good');
  assert.deepEqual(
    e.checked.map((x) => x.disposition),
    ['completed-witness-rejection', 'certified'],
  );
  assert.equal(
    selectCertifiedOperationalAdaptation({ ...r, maxCandidateChecks: 1 }).status,
    'operational-search-budget-exhausted',
  );
  assert.equal(
    selectCertifiedOperationalAdaptation({ ...r, maxTransportWork: 1 }).status,
    'lower-ranked-operational-witness-unresolved',
  );
});
