import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateFrozenDecoderAudit,
  type SimulatedFrozenDecoderAuditRequest,
} from '../src/research/simulated-frozen-decoder-audit.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const alpha = f(1, 60);
const r: SimulatedFrozenDecoderAuditRequest = {
  model: {
    contextId: 'frozen-categorical',
    syndromeBits: 0,
    maxRationalBits: 128,
    groups: [
      {
        id: 'exclusive',
        outcomes: [
          { id: 'A1', probability: f(2, 5), syndrome: '', logical: 0 },
          { id: 'A2', probability: f(2, 5), syndrome: '', logical: 0 },
          { id: 'B', probability: f(1, 5), syndrome: '', logical: 1 },
        ],
      },
    ],
  },
  plans: [{ syndrome: '', prediction: 1, foundConfigurations: [['A1'], ['B']] }],
  maxConfigurations: 10,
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
    maxWork: 100000,
  },
};
test('actual frozen categorical decoder marker simulation is deterministic and counts the entire declared population', () => {
  const a = simulateFrozenDecoderAudit(r),
    b = simulateFrozenDecoderAudit(r);
  assert.equal(a.status, 'simulated-audit-certified-under-declared-model');
  assert.deepEqual(a, b);
  const e = a.evidence;
  assert.ok(e);
  assert.equal(e.attemptedShots, 256);
  assert.ok(e.markedFailures <= e.failures && e.failures <= 256);
  assert.deepEqual(e.exactFoundMassOptimalFailureLower, f(1, 5));
  assert.equal(e.recordDigest.length, 64);
  assert.equal(e.confidence.certificate?.shots, 256);
  assert.equal(e.empiricalHardwareClaimAllowed, false);
  assert.equal(
    simulateFrozenDecoderAudit({ ...r, maxRandomWords: 1 }).status,
    'sampling-work-budget-exhausted',
  );
  assert.throws(() => simulateFrozenDecoderAudit({ ...r, plans: [] }), /full frozen/);
});
