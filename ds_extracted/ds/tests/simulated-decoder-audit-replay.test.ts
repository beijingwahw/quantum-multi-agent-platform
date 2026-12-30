import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateFrozenDecoderAudit,
  type SimulatedFrozenDecoderAuditRequest,
} from '../src/research/simulated-frozen-decoder-audit.js';
import { verifySimulatedFrozenDecoderAuditReplay } from '../src/research/simulated-decoder-audit-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const alpha = f(1, 60);
const r: SimulatedFrozenDecoderAuditRequest = {
  model: {
    contextId: 'frozen-replay',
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
  attemptedShots: 128,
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
test('independently replay frozen categorical draws and marking tickets to reject altered counts and record identity', () => {
  const source = simulateFrozenDecoderAudit(r);
  assert.ok(source.evidence);
  const result = verifySimulatedFrozenDecoderAuditReplay(r, source, 10000);
  assert.equal(result.status, 'verified');
  assert.equal(result.evidence?.shotsReplayed, 128);
  assert.equal(
    verifySimulatedFrozenDecoderAuditReplay(
      r,
      {
        ...source,
        evidence: { ...source.evidence, markedFailures: source.evidence.markedFailures + 1 },
      },
      10000,
    ).status,
    'audit-artifact-mismatch',
  );
  assert.equal(
    verifySimulatedFrozenDecoderAuditReplay({ ...r, markerSeed: 178 }, source, 10000).status,
    'audit-artifact-mismatch',
  );
  assert.equal(
    verifySimulatedFrozenDecoderAuditReplay(r, source, 1).status,
    'audit-replay-withheld',
  );
});
