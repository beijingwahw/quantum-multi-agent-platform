import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invertExactBinomialLowerBracket } from '../src/research/exact-binomial-confidence.js';
import { boundDecoderAuditHeadroom } from '../src/research/decoder-audit-confidence.js';
import { certifyRmAcceptanceConfidence } from '../src/research/rm-acceptance-confidence.js';
test('shared exact tail inversion gives complementary decoder/RM endpoints and uses shorter tail', () => {
  const alpha = { p: 1n, q: 20n };
  const small = invertExactBinomialLowerBracket(128, 1, alpha, 16, 4096, 10000);
  assert.ok(small);
  assert.ok(small.requiredWork < 100);
  for (let m = 1; m <= 8; m++) {
    const decoder = boundDecoderAuditHeadroom({
      planDigest: 'a'.repeat(64),
      samplingModel: 'fixed-iid-simulated-faults-frozen-plan',
      attemptedShots: 10,
      failures: 8,
      markedFailures: m,
      alpha: { numerator: '1', denominator: '20' },
      gridBits: 16,
    });
    const rm = certifyRmAcceptanceConfidence({
      attempts: 8,
      passed: m,
      alpha: { numerator: 1, denominator: 20 },
      precisionBits: 16,
      maxIntegerBits: 4096,
      maxWork: 10000,
      assumptions: {
        attemptCountFixed: true,
        allAttemptsRecorded: true,
        independentStationaryBlocks: true,
        idealIndependentInputPhaseErrors: true,
      },
    });
    assert.ok(rm.certificate);
    const lo = rm.certificate.acceptanceLower,
      hi = decoder.upper;
    assert.equal(
      BigInt(lo.numerator) * BigInt(hi.denominator) + BigInt(hi.numerator) * BigInt(lo.denominator),
      BigInt(lo.denominator) * BigInt(hi.denominator),
    );
  }
});
