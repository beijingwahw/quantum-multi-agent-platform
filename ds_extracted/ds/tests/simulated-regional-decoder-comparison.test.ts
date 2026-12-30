import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateRegionalDecoderComparison,
  type SimulatedRegionalDecoderComparisonRequest,
} from '../src/research/simulated-regional-decoder-comparison.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const alpha = f(1, 60);
const r: SimulatedRegionalDecoderComparisonRequest = {
  model: {
    contextId: 'paired-regional',
    syndromeBits: 0,
    maxRationalBits: 128,
    groups: [
      {
        id: 'inside',
        outcomes: [
          { id: 'A1', syndrome: '', logical: 0, probability: f(1, 10) },
          { id: 'A2', syndrome: '', logical: 0, probability: f(4, 10) },
          { id: 'B1', syndrome: '', logical: 1, probability: f(4, 10) },
          { id: 'B2', syndrome: '', logical: 1, probability: f(1, 10) },
        ],
      },
    ],
  },
  plans: [
    {
      syndrome: '',
      prediction: 1,
      foundConfigurations: [['A1'], ['B1']],
      variedGroupIndices: [0],
      regionalFoundConfigurations: [['A2'], ['B2']],
    },
  ],
  maxConfigurations: 8,
  attemptedShots: 256,
  faultSeed: 42,
  markerSeed: 177,
  ticketBits: 16,
  maxRandomWords: 10000,
  confidence: {
    gridBits: 12,
    alphaDecoderUpper: alpha,
    alphaOptimalLower: alpha,
    alphaConditionalHeadroom: alpha,
    maximumFamilyAlpha: f(1, 20),
    maxIntegerBits: 4096,
    maxWork: 200000,
  },
};
test('complete paired regional simulation cannot revoke main marks and binds exact discrete expectations', () => {
  const e = simulateRegionalDecoderComparison(r);
  assert.equal(e.status, 'simulated-comparison-complete');
  assert.ok(e.evidence);
  assert.ok(e.evidence.addedMarks > 0);
  assert.equal(e.evidence.regionalMarks - e.evidence.mainMarks, e.evidence.addedMarks);
  assert.ok(e.evidence.regionalMarks <= e.evidence.failures);
  assert.deepEqual(e.evidence.exactMainTicketMass.discreteMarkedMass, f(1, 10));
  assert.deepEqual(e.evidence.exactRegionalTicketMass.discreteMarkedMass, f(7, 40));
  assert.deepEqual(simulateRegionalDecoderComparison(r), e);
  assert.equal(
    simulateRegionalDecoderComparison({ ...r, maxRandomWords: 1 }).status,
    'sampling-work-budget-exhausted',
  );
});
