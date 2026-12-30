import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateCategoricalDecoderAuditReference,
  type CategoricalDecoderAuditReferenceRequest,
} from '../src/research/categorical-decoder-audit-reference.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) }),
  a = f(1, 60);
const r: CategoricalDecoderAuditReferenceRequest = {
  maxReferenceStates: 32,
  maxReferenceTransitions: 32,
  simulation: {
    model: {
      contextId: 'audit-reference-four-sector',
      syndromeBits: 0,
      logicalBits: 2,
      maxRationalBits: 128,
      groups: [
        {
          id: 'g',
          outcomes: [
            { id: 'A', syndrome: '', sector: '00', probability: f(4, 10) },
            { id: 'B', syndrome: '', sector: '01', probability: f(3, 10) },
            { id: 'C', syndrome: '', sector: '10', probability: f(2, 10) },
            { id: 'D', syndrome: '', sector: '11', probability: f(1, 10) },
          ],
        },
      ],
    },
    plans: [
      {
        syndrome: '',
        prediction: '01',
        directions: [
          [['A'], ['B'], ['C']],
          [['B'], ['D']],
        ],
      },
    ],
    maxConfigurations: 10,
    attemptedShots: 256,
    faultSeed: 42,
    markerSeed: 177,
    ticketBits: 16,
    maxRandomWords: 10000,
    confidence: {
      gridBits: 12,
      alphaDecoderUpper: a,
      alphaOptimalLower: a,
      alphaConditionalHeadroom: a,
      maximumFamilyAlpha: f(1, 20),
      maxIntegerBits: 4096,
      maxWork: 200000,
    },
  },
};
test('exact categorical MAP reference binds declared audit marked mass and conditional simulated confidence without device claims', () => {
  const e = evaluateCategoricalDecoderAuditReference(r);
  assert.equal(e.status, 'reference-compared');
  assert.ok(e.evidence);
  assert.deepEqual(e.evidence.exactReference.exactOptimalLogicalFailure, f(3, 5));
  assert.deepEqual(e.evidence.exactReference.exactDecoderLogicalFailure, f(7, 10));
  assert.deepEqual(e.evidence.exactHeadroom, f(1, 7));
  assert.ok(e.evidence.confidenceSampleCoverage);
  assert.equal(
    e.evidence.confidenceSampleCoverage.classification,
    'one-simulated-sample-coverage-observation-not-proof-of-universal-coverage',
  );
  assert.equal(e.evidence.empiricalHardwareClaimAllowed, false);
  assert.equal(
    evaluateCategoricalDecoderAuditReference({ ...r, maxReferenceStates: 1 }).status,
    'exact-reference-withheld',
  );
  assert.equal(
    evaluateCategoricalDecoderAuditReference({
      ...r,
      simulation: { ...r.simulation, maxRandomWords: 1 },
    }).status,
    'simulation-withheld',
  );
});
