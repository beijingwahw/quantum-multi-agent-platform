import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFiniteBinaryFramePublicMixture } from '../src/research/finite-binary-frame-public-mixture.js';
import { verifyFiniteBinaryFramePublicMixture } from '../src/research/finite-binary-frame-public-mixture-replay.js';
test('exact finite counterexample: a public encoder mixture strictly improves every deterministic one-bit encoder at 70% coverage', () => {
  const senderRecords = ['a', 'b', 'c', 'd'],
    receiverRecords = ['x', 'y'],
    masses = [4, 14, 4, 4, 5, 6, 15, 6, 10, 9, 0, 13, 11, 1, 9, 9];
  let i = 0;
  const atoms = senderRecords.flatMap((sender) =>
      receiverRecords.flatMap((receiver) =>
        ([0, 1] as const).map((hiddenBit) => ({
          sender,
          receiver,
          hiddenBit,
          numerator: String(masses[i++]!),
        })),
      ),
    ),
    r = {
      law: { senderRecords, receiverRecords, denominator: '120', atoms, maxIntegerBits: 256 },
      coverage: { numerator: '7', denominator: '10' },
      bitBudget: 1,
      maxEncoderEvaluations: 32,
      maxTotalPosteriorWork: 1000,
      maxCurvePoints: 1000,
    };
  const p = optimizeFiniteBinaryFramePublicMixture(r);
  assert.equal(p.certificate?.strictPublicMixtureImprovement, true);
  assert.deepEqual(p.certificate?.deterministicMinimumRisk, { numerator: '19', denominator: '62' });
  assert.deepEqual(p.certificate?.selectiveRisk, { numerator: '479', denominator: '1596' });
  assert.deepEqual(p.certificate?.rightPolicyProbability, { numerator: '10', denominator: '19' });
  assert.equal(
    verifyFiniteBinaryFramePublicMixture(r, p, 1000).status,
    'verified-complete-finite-public-coin-mixture-optimum',
  );
});
